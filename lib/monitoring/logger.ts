import fs from 'fs';
import path from 'path';

const logDirectory = path.join(process.cwd(), 'logs');
const logFilePath = path.join(logDirectory, 'usage-log.jsonl');

const chatInputPricePerMillionTokensUsd = 0.25;
const chatOutputPricePerMillionTokensUsd = 1.50;
const embeddingInputPricePerMillionTokensUsd = 0.15;

export interface ChatUsageLogInput
{
	model: string;
	inputTokens: number | null | undefined;
	outputTokens: number | null | undefined;
	latencyMs?: number | null;
	firstTokenLatencyMs?: number | null;
}

export interface EmbeddingUsageLogInput
{
	model: string;
	inputTokens: number | null | undefined;
	latencyMs?: number | null;
}

function ensureLogDirectoryExists(): void
{
	if (!fs.existsSync(logDirectory))
	{
		fs.mkdirSync(logDirectory, { recursive: true });
	}
}

function estimateChatCostUsd(inputTokens: number, outputTokens: number): number
{
	const inputCost = (inputTokens / 1000000) * chatInputPricePerMillionTokensUsd;
	const outputCost = (outputTokens / 1000000) * chatOutputPricePerMillionTokensUsd;
	return inputCost + outputCost;
}

function estimateEmbeddingCostUsd(inputTokens: number): number
{
	return (inputTokens / 1000000) * embeddingInputPricePerMillionTokensUsd;
}

export function logChatUsage(entry: ChatUsageLogInput): void
{
	ensureLogDirectoryExists();

	const inputTokens = entry.inputTokens ?? 0;
	const outputTokens = entry.outputTokens ?? 0;

	const logLine = {
		timestamp: new Date().toISOString(),
		operation: 'chat',
		model: entry.model,
		inputTokens,
		outputTokens,
		totalTokens: inputTokens + outputTokens,
		estimatedCostUsd: Number(estimateChatCostUsd(inputTokens, outputTokens).toFixed(6)),
		latencyMs: entry.latencyMs ?? null,
		firstTokenLatencyMs: entry.firstTokenLatencyMs ?? null,
	};

	fs.appendFileSync(logFilePath, JSON.stringify(logLine) + '\n', 'utf-8');
}

export function logEmbeddingUsage(entry: EmbeddingUsageLogInput): void
{
	ensureLogDirectoryExists();

	const inputTokens = entry.inputTokens ?? 0;

	const logLine = {
		timestamp: new Date().toISOString(),
		operation: 'embedding',
		model: entry.model,
		inputTokens,
		outputTokens: 0,
		totalTokens: inputTokens,
		estimatedCostUsd: Number(estimateEmbeddingCostUsd(inputTokens).toFixed(6)),
		latencyMs: entry.latencyMs ?? null,
		firstTokenLatencyMs: null,
	};

	fs.appendFileSync(logFilePath, JSON.stringify(logLine) + '\n', 'utf-8');
}
