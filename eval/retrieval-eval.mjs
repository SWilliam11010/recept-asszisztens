import { google } from "@ai-sdk/google";
import { embed, embedMany } from "ai";
import fs from "node:fs";
import path from "node:path";
import { chunkBySection, chunkByFixedSize } from "./chunking-strategies.mjs";

const GOOGLE_GENERATIVE_AI_API_KEY = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const RECIPES_PATH = process.env.RECIPES_PATH || "../receptek.md";
const EMBEDDING_MODEL_NAME = "gemini-embedding-001";
const EMBEDDING_DIMENSIONS = Number(process.env.EMBEDDING_DIMENSIONS || 1536);
const TOP_K = 4;

if (!GOOGLE_GENERATIVE_AI_API_KEY)
{
	console.error("Hiányzik a GOOGLE_GENERATIVE_AI_API_KEY env változó.");
	process.exit(1);
}

const embeddingModel = google.textEmbeddingModel(EMBEDDING_MODEL_NAME);

function cosineSimilarity(vectorA, vectorB)
{
	let dotProduct = 0;
	let magnitudeA = 0;
	let magnitudeB = 0;

	for (let index = 0; index < vectorA.length; index++)
	{
		dotProduct += vectorA[index] * vectorB[index];
		magnitudeA += vectorA[index] * vectorA[index];
		magnitudeB += vectorB[index] * vectorB[index];
	}

	return dotProduct / (Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB));
}

function sleep(milliseconds)
{
	return new Promise(function (resolve) { setTimeout(resolve, milliseconds); });
}

async function embedChunks(chunks)
{
	const batchSize = 80;
	const delayBetweenBatchesMs = 65000;
	const allEmbeddings = [];

	for (let batchStart = 0; batchStart < chunks.length; batchStart += batchSize)
	{
		const batch = chunks.slice(batchStart, batchStart + batchSize);

		const { embeddings } = await embedMany({
			model: embeddingModel,
			values: batch.map(function (chunk) { return chunk.content; }),
			providerOptions: {
				google: {
					outputDimensionality: EMBEDDING_DIMENSIONS,
					taskType: "RETRIEVAL_DOCUMENT",
				},
			},
		});

		allEmbeddings.push(...embeddings);

		const isLastBatch = batchStart + batchSize >= chunks.length;
		if (!isLastBatch)
		{
			console.log(`  ...${allEmbeddings.length}/${chunks.length} chunk beágyazva, várakozás a kvóta miatt...`);
			await sleep(delayBetweenBatchesMs);
		}
	}

	return chunks.map(function (chunk, index)
	{
		return { ...chunk, embedding: allEmbeddings[index] };
	});
}

async function embedQuery(queryText)
{
	const { embedding } = await embed({
		model: embeddingModel,
		value: queryText,
		providerOptions: {
			google: {
				outputDimensionality: EMBEDDING_DIMENSIONS,
				taskType: "RETRIEVAL_QUERY",
			},
		},
	});

	return embedding;
}

function retrieveTopK(queryEmbedding, embeddedChunks, topK)
{
	const scored = embeddedChunks.map(function (chunk)
	{
		return { ...chunk, similarity: cosineSimilarity(queryEmbedding, chunk.embedding) };
	});

	scored.sort(function (a, b) { return b.similarity - a.similarity; });

	return scored.slice(0, topK);
}

function computeMetricsForQuery(retrievedChunks, relevantRecipes)
{
	const relevantSet = new Set(relevantRecipes);

	const retrievedRelevantFlags = retrievedChunks.map(function (chunk)
	{
		return chunk.relevantRecipes.some(function (recipeNumber)
		{
			return relevantSet.has(recipeNumber);
		});
	});

	const relevantRetrievedCount = retrievedRelevantFlags.filter(Boolean).length;

	const precision = retrievedChunks.length === 0 ? 0 : relevantRetrievedCount / retrievedChunks.length;

	const recall = relevantSet.size === 0 ? 0 : Math.min(relevantRetrievedCount, relevantSet.size) / relevantSet.size;

	const firstRelevantIndex = retrievedRelevantFlags.findIndex(Boolean);
	const reciprocalRank = firstRelevantIndex === -1 ? 0 : 1 / (firstRelevantIndex + 1);

	return { precision, recall, reciprocalRank };
}

async function evaluateStrategy(strategyName, chunks, testCases)
{
	console.log(`\n=== Stratégia: ${strategyName} (${chunks.length} chunk) ===`);

	const embeddedChunks = await embedChunks(chunks);

	console.log("  ...várakozás a kvóta felszabadulására a lekérdezések előtt...");
	await sleep(10000);

	const perQueryResults = [];

	for (const testCase of testCases)
	{
		const queryEmbedding = await embedQuery(testCase.query);
		const topChunks = retrieveTopK(queryEmbedding, embeddedChunks, TOP_K);
		const metrics = computeMetricsForQuery(topChunks, testCase.relevantRecipes);

		perQueryResults.push({
			id: testCase.id,
			query: testCase.query,
			...metrics,
		});

		console.log(`  ${testCase.id}: precision=${metrics.precision.toFixed(2)} recall=${metrics.recall.toFixed(2)} reciprocalRank=${metrics.reciprocalRank.toFixed(2)}`);

		await sleep(700);
	}

	const averagePrecision = perQueryResults.reduce(function (sum, r) { return sum + r.precision; }, 0) / perQueryResults.length;
	const averageRecall = perQueryResults.reduce(function (sum, r) { return sum + r.recall; }, 0) / perQueryResults.length;
	const meanReciprocalRank = perQueryResults.reduce(function (sum, r) { return sum + r.reciprocalRank; }, 0) / perQueryResults.length;

	return {
		strategy: strategyName,
		chunkCount: chunks.length,
		averagePrecision,
		averageRecall,
		meanReciprocalRank,
		perQueryResults,
	};
}

async function main()
{
	const documentText = fs.readFileSync(path.resolve(RECIPES_PATH), "utf-8");
	const testCases = JSON.parse(fs.readFileSync(path.resolve("retrieval-testcases.json"), "utf-8"));

	const sectionChunks = chunkBySection(documentText);
	const fixedSizeChunks = chunkByFixedSize(documentText, 350, 50);

	const sectionResult = await evaluateStrategy("recept-szintű (## chunking)", sectionChunks, testCases);

	console.log("\n...hosszabb várakozás a két stratégia között, a kvótaablak nullázásáért...");
	await sleep(70000);

	const fixedSizeResult = await evaluateStrategy("fixed-size (350 karakter, 50 átfedés)", fixedSizeChunks, testCases);

	console.log("\n=== ÖSSZEGZÉS ===");
	console.log(`Recept-szintű:  precision=${sectionResult.averagePrecision.toFixed(3)}  recall=${sectionResult.averageRecall.toFixed(3)}  MRR=${sectionResult.meanReciprocalRank.toFixed(3)}`);
	console.log(`Fixed-size:     precision=${fixedSizeResult.averagePrecision.toFixed(3)}  recall=${fixedSizeResult.averageRecall.toFixed(3)}  MRR=${fixedSizeResult.meanReciprocalRank.toFixed(3)}`);

	const outDir = path.resolve("results");
	fs.mkdirSync(outDir, { recursive: true });
	const outPath = path.join(outDir, "retrieval-eval.json");
	fs.writeFileSync(outPath, JSON.stringify({ sectionResult, fixedSizeResult }, null, 2), "utf-8");
	console.log(`\nMentve: ${outPath}`);
}

main().catch(function (error)
{
	console.error(error);
	process.exit(1);
});
