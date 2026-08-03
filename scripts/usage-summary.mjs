import fs from "node:fs";
import path from "node:path";

const logFilePath = path.resolve("logs/usage-log.jsonl");

function loadLogEntries()
{
	if (!fs.existsSync(logFilePath))
	{
		console.error(`Nincs naplófájl itt: ${logFilePath}`);
		process.exit(1);
	}

	const rawLines = fs.readFileSync(logFilePath, "utf-8").split("\n").filter(function (line) { return line.trim() !== ""; });

	return rawLines.map(function (line) { return JSON.parse(line); });
}

function average(numbers)
{
	if (numbers.length === 0) return 0;
	return numbers.reduce(function (sum, value) { return sum + value; }, 0) / numbers.length;
}

function summarizeOperation(entries, operationName)
{
	const filtered = entries.filter(function (entry) { return entry.operation === operationName; });
	if (filtered.length === 0)
	{
		console.log(`\n${operationName}: nincs adat`);
		return;
	}

	const totalTokens = filtered.reduce(function (sum, entry) { return sum + (entry.totalTokens ?? 0); }, 0);
	const totalCostUsd = filtered.reduce(function (sum, entry) { return sum + (entry.estimatedCostUsd ?? 0); }, 0);
	const averageLatencyMs = average(filtered.map(function (entry) { return entry.latencyMs ?? 0; }));

	console.log(`\n=== ${operationName} (${filtered.length} hívás) ===`);
	console.log(`Összes token: ${totalTokens}`);
	console.log(`Becsült összköltség: $${totalCostUsd.toFixed(6)}`);
	console.log(`Átlagos válaszidő: ${averageLatencyMs.toFixed(0)} ms`);

	if (operationName === "chat")
	{
		const firstTokenLatencies = filtered
			.map(function (entry) { return entry.firstTokenLatencyMs; })
			.filter(function (value) { return typeof value === "number"; });

		if (firstTokenLatencies.length > 0)
		{
			console.log(`Átlagos idő az első tokenig: ${average(firstTokenLatencies).toFixed(0)} ms`);
		}
	}
}

function main()
{
	const entries = loadLogEntries();

	console.log(`Beolvasott naplóbejegyzések: ${entries.length}`);

	summarizeOperation(entries, "chat");
	summarizeOperation(entries, "embedding");

	const totalCostUsd = entries.reduce(function (sum, entry) { return sum + (entry.estimatedCostUsd ?? 0); }, 0);
	console.log(`\n=== ÖSSZESEN ===`);
	console.log(`Becsült teljes költség eddig: $${totalCostUsd.toFixed(6)}`);
}

main();
