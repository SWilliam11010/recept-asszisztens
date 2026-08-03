import { google } from '@ai-sdk/google';
import { embed, embedMany } from 'ai';
import { cosineDistance, desc, gt, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { embeddings } from '@/lib/db/schema/resources';
import { logEmbeddingUsage } from '@/lib/monitoring/logger';

const embeddingModelName = 'gemini-embedding-001';
const embeddingModel = google.textEmbeddingModel(embeddingModelName);

function estimateTokenCount(text: string): number
{
    return Math.ceil(text.length / 4);
}

const embeddingDimensions = 1536;

function normalizeVector(vector: number[]): number[]
{
    let sumOfSquares = 0;
    for (const value of vector)
    {
        sumOfSquares += value * value;
    }
    const magnitude = Math.sqrt(sumOfSquares);
    if (magnitude === 0)
    {
        return vector;
    }
    return vector.map(function (value)
    {
        return value / magnitude;
    });
}

function generateSentenceChunks(inputText: string): string[]
{
    return inputText
        .trim()
        .split('.')
        .filter(function (sentence)
        {
            return sentence !== '';
        });
}

function generateSectionChunks(inputText: string): string[]
{
    const lines = inputText.split('\n');

    let documentTitle = '';
    for (const line of lines)
    {
        const titleMatch = line.match(/^#\s+(.+)$/);
        if (titleMatch)
        {
            documentTitle = titleMatch[1].trim();
            break;
        }
    }

    const sections: string[] = [];
    let currentSectionLines: string[] = [];

    function flushCurrentSection()
    {
        const sectionText = currentSectionLines.join('\n').trim();
        if (sectionText !== '')
        {
            sections.push(sectionText);
        }
        currentSectionLines = [];
    }

    for (const line of lines)
    {
        if (/^##\s+/.test(line))
        {
            flushCurrentSection();
            currentSectionLines.push(line);
        }
        else if (/^#\s+/.test(line))
        {
            continue;
        }
        else
        {
            currentSectionLines.push(line);
        }
    }
    flushCurrentSection();

    const prefixedSections = sections.map(function (sectionText)
    {
        return documentTitle ? `${documentTitle}\n${sectionText}` : sectionText;
    });

    if (prefixedSections.length === 0)
    {
        const wholeDocument = inputText.trim();
        return wholeDocument === '' ? [] : [wholeDocument];
    }

    return prefixedSections;
}

export async function generateEmbeddings(inputText: string): Promise<Array<{ embedding: number[]; content: string }>>
{
    const chunks = generateSentenceChunks(inputText);
    const startTime = Date.now();
    const embeddingResult = await embedMany({
        model: embeddingModel,
        values: chunks,
        providerOptions: {
            google: {
                outputDimensionality: embeddingDimensions,
                taskType: 'RETRIEVAL_DOCUMENT',
            },
        },
    });
    logEmbeddingUsage({
        model: embeddingModelName,
        inputTokens: embeddingResult.usage?.tokens || estimateTokenCount(chunks.join(' ')),
        latencyMs: Date.now() - startTime,
    });
    return embeddingResult.embeddings.map(function (embeddingVector, index)
    {
        return { content: chunks[index], embedding: normalizeVector(embeddingVector) };
    });
}

export async function generateDocumentEmbeddings(inputText: string): Promise<Array<{ embedding: number[]; content: string }>>
{
    const chunks = generateSectionChunks(inputText);
    if (chunks.length === 0)
    {
        return [];
    }

    const startTime = Date.now();
    const embeddingResult = await embedMany({
        model: embeddingModel,
        values: chunks,
        providerOptions: {
            google: {
                outputDimensionality: embeddingDimensions,
                taskType: 'RETRIEVAL_DOCUMENT',
            },
        },
    });
    logEmbeddingUsage({
        model: embeddingModelName,
        inputTokens: embeddingResult.usage?.tokens || estimateTokenCount(chunks.join(' ')),
        latencyMs: Date.now() - startTime,
    });
    return embeddingResult.embeddings.map(function (embeddingVector, index)
    {
        return { content: chunks[index], embedding: normalizeVector(embeddingVector) };
    });
}

export async function generateEmbedding(inputText: string): Promise<number[]>
{
    const cleanedInput = inputText.replaceAll('\\n', ' ');
    const startTime = Date.now();
    const embeddingResult = await embed({
        model: embeddingModel,
        value: cleanedInput,
        providerOptions: {
            google: {
                outputDimensionality: embeddingDimensions,
                taskType: 'RETRIEVAL_QUERY',
            },
        },
    });
    logEmbeddingUsage({
        model: embeddingModelName,
        inputTokens: embeddingResult.usage?.tokens || estimateTokenCount(cleanedInput),
        latencyMs: Date.now() - startTime,
    });
    return normalizeVector(embeddingResult.embedding);
}

function rerankRecords(query: string, records: Array<{ content: string; similarity: number }>)
{
    const queryTerms = query.toLowerCase().split(/\s+/).filter(function (term)
    {
        return term.length > 2;
    });

    return records.map(function (record)
    {
        const contentLower = record.content.toLowerCase();
        let keywordScore = 0;
        for (const term of queryTerms)
        {
            if (contentLower.includes(term))
            {
                keywordScore += 0.05;
            }
        }
        return {
            content: record.content,
            score: record.similarity + keywordScore,
        };
    }).sort(function (a, b)
    {
        return b.score - a.score;
    });
}

export async function findRelevantContent(userQuery: string)
{
    const userQueryEmbedding = await generateEmbedding(userQuery);
    const similarityScore = sql<number>`1 - (${cosineDistance(embeddings.embedding, userQueryEmbedding)})`;

    const similarRecords = await db
        .select({ content: embeddings.content, similarity: similarityScore })
        .from(embeddings)
        .where(gt(similarityScore, 0.3))
        .orderBy(function (record)
        {
            return desc(record.similarity);
        })
        .limit(8);

    if (similarRecords.length === 0)
    {
        return 'Nem található releváns információ a tudásbázisban.';
    }

    const reranked = rerankRecords(userQuery, similarRecords).slice(0, 4);

    return reranked.map(function (record)
    {
        return record.content;
    }).join('\n');
}