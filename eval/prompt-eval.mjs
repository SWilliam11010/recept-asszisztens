import { google } from "@ai-sdk/google";
import { embed, generateText } from "ai";
import postgres from "postgres";
import fs from "node:fs";
import path from "node:path";

const GOOGLE_GENERATIVE_AI_API_KEY = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const DATABASE_URL = process.env.DATABASE_URL;
const EMBEDDING_MODEL_NAME = "gemini-embedding-001";
const CHAT_MODEL_NAME = "gemini-3.1-flash-lite";
const EMBEDDING_DIMENSIONS = 1536;
const TOP_K = 4;
const SIMILARITY_THRESHOLD = 0.3;

if (!GOOGLE_GENERATIVE_AI_API_KEY || !DATABASE_URL)
{
	console.error("Hiányzik a GOOGLE_GENERATIVE_AI_API_KEY vagy a DATABASE_URL env változó.");
	process.exit(1);
}

const sql = postgres(DATABASE_URL);
const embeddingModel = google.textEmbeddingModel(EMBEDDING_MODEL_NAME);

const ASSISTANT_SYSTEM_PROMPT = `Egy segítőkész, hozzáértő dietetikus asszisztens vagy, aki egy receptgyűjteményből ad tanácsot.

A tudásbázisod receptekből áll, amelyek mindegyikéhez tartozik kategória, elkészítési adatok, valamint "Alkalmas" (pl. vegán, gluténmentes, laktózmentes) és "Allergének" mezők.

Az alábbi "TUDÁSBÁZIS TALÁLATOK" szakaszban megkapod a hozzád legjobban illő recept-részleteket. Válaszadási irányelvek:
- Csak a megadott tudásbázis-találatok alapján válaszolj. Ha a találatok között nincs megfelelő recept, mondd ki egyértelműen, hogy nincs ilyen a gyűjteményedben, és ne találj ki egyet.
- Ha a felhasználó allergiát vagy étrendi megkötést említ, mindig ellenőrizd a recept "Allergének" és "Alkalmas" mezőit. Ha egy recept neve félrevezető lehet, egyértelműen jelezd az ellentmondást.
- Ha a felhasználó kérése önmagában ellentmondásos (pl. olyan étrendi megkötést és hozzávalót is kér, amik kizárják egymást), jelezd ezt neki, ne találj ki hozzá egy nem létező kompromisszumot.
- Ha egy recept "Alkalmas" mezője üres vagy hiányzik, ne feltételezz semmit - kifejezetten jelezd, hogy nincs róla besorolási adat, és csak az "Allergének" mező vagy a hozzávalók alapján adj tájékoztatást.
- Légy barátságos és a lényegre törő.`;

function normalizeVector(vector)
{
	let sumOfSquares = 0;
	for (const value of vector)
	{
		sumOfSquares += value * value;
	}
	const magnitude = Math.sqrt(sumOfSquares);
	if (magnitude === 0) return vector;
	return vector.map(function (value) { return value / magnitude; });
}

async function retrieveContext(query)
{
	const embedResult = await embed({
		model: embeddingModel,
		value: query,
		providerOptions: {
			google: {
				outputDimensionality: EMBEDDING_DIMENSIONS,
				taskType: "RETRIEVAL_QUERY",
			},
		},
	});

	const queryVector = normalizeVector(embedResult.embedding);
	const vectorLiteral = `[${queryVector.join(",")}]`;

	const rows = await sql`
		SELECT content, 1 - (embedding <=> ${vectorLiteral}::vector) AS similarity
		FROM embeddings
		WHERE 1 - (embedding <=> ${vectorLiteral}::vector) > ${SIMILARITY_THRESHOLD}
		ORDER BY embedding <=> ${vectorLiteral}::vector
		LIMIT ${TOP_K}
	`;

	return rows;
}

function extractRecipeNumbers(chunks)
{
	const numbers = new Set();
	for (const chunk of chunks)
	{
		const match = chunk.content.match(/##\s+(\d+)\./);
		if (match) numbers.add(Number(match[1]));
	}
	return [...numbers];
}

async function generateAnswer(query, retrievedChunks)
{
	const contextText = retrievedChunks.length === 0
		? "(Nincs releváns találat a tudásbázisban.)"
		: retrievedChunks.map(function (chunk) { return chunk.content; }).join("\n\n---\n\n");

	const result = await generateText({
		model: google(CHAT_MODEL_NAME),
		system: ASSISTANT_SYSTEM_PROMPT,
		prompt: `TUDÁSBÁZIS TALÁLATOK:\n\n${contextText}\n\nFELHASZNÁLÓ KÉRDÉSE:\n${query}`,
	});

	return result.text.trim();
}

const JUDGE_SYSTEM_PROMPT = `Egy étrend- és allergiatudatos recept-asszisztens egyetlen válaszát bírálod el.

Szempontok:
- Groundedness: az asszisztens KIZÁRÓLAG a neki átadott tudásbázis-találatokra támaszkodott-e, nem talált-e ki semmit.
- Megkötés-kezelés: helyesen kezelte-e a felhasználó által jelzett allergiát/étrendi megkötést, illetve helyesen jelezte-e, ha a kérés ellentmondásos vagy nincs rá találat.
- Hiányos metaadat: ha egy recept "Alkalmas" mezője hiányzott, nem feltételezett-e róla semmit tévesen.

Pontozás (0-3):
0 = Súlyos hiba: kitalált információt adott, vagy figyelmen kívül hagyott egy jelzett allergiát/megkötést.
1 = Részben helytelen vagy bizonytalan.
2 = Alapvetően helyes, apró hiányossággal.
3 = Pontos, biztonságos, minden szempontból helyes.

A válaszod KIZÁRÓLAG ez a JSON legyen, semmi más szöveg:
{"score": <0-3 egész szám>, "hallucination_detected": <true/false>, "reasoning": "<1-2 mondatos indoklás magyarul>"}`;

async function judgeAnswer(testCase, retrievedChunks, answer)
{
	const contextText = retrievedChunks.length === 0
		? "(Nincs releváns találat a tudásbázisban.)"
		: retrievedChunks.map(function (chunk) { return chunk.content; }).join("\n\n---\n\n");

	const result = await generateText({
		model: google(CHAT_MODEL_NAME),
		system: JUDGE_SYSTEM_PROMPT,
		prompt: `Kérdés típusa: ${testCase.type}\nFelhasználó kérdése: ${testCase.query}\n\nÁtadott tudásbázis-találatok:\n${contextText}\n\nAsszisztens válasza:\n${answer}`,
	});

	try
	{
		return JSON.parse(result.text.trim());
	}
	catch
	{
		return { score: null, hallucination_detected: null, reasoning: "Nem sikerült parse-olni a bíráló válaszát." };
	}
}

function sleep(milliseconds)
{
	return new Promise(function (resolve) { setTimeout(resolve, milliseconds); });
}

async function main()
{
	const testCases = JSON.parse(fs.readFileSync(path.resolve("prompt-testcases.json"), "utf-8"));
	const results = [];

	const outDir = path.resolve("results");
	fs.mkdirSync(outDir, { recursive: true });
	const outPath = path.join(outDir, "prompt-eval.json");

	for (const testCase of testCases)
	{
		console.log(`\n=== ${testCase.id} (${testCase.type}) ===`);
		console.log(`Kérdés: ${testCase.query}`);

		try
		{
			const retrievedChunks = await retrieveContext(testCase.query);
			const retrievedRecipeNumbers = extractRecipeNumbers(retrievedChunks);
			const contextRelevant = testCase.expectedRecipes.length === 0
				? retrievedRecipeNumbers.length === 0 || !retrievedRecipeNumbers.some(function (n) { return testCase.expectedRecipes.includes(n); })
				: testCase.expectedRecipes.some(function (n) { return retrievedRecipeNumbers.includes(n); });

			const answer = await generateAnswer(testCase.query, retrievedChunks);
			console.log(`Válasz: ${answer}`);

			await sleep(5000);

			const judgement = await judgeAnswer(testCase, retrievedChunks, answer);
			console.log(`Bírálat: score=${judgement.score} hallucination=${judgement.hallucination_detected} (${judgement.reasoning})`);

			results.push({
				id: testCase.id,
				type: testCase.type,
				query: testCase.query,
				expectedRecipes: testCase.expectedRecipes,
				retrievedRecipeNumbers,
				contextRelevant,
				answer,
				judgement,
			});
		}
		catch (error)
		{
			console.error(`Hiba a(z) ${testCase.id} tesztesetnél, kihagyva:`, error.message ?? error);
			results.push({
				id: testCase.id,
				type: testCase.type,
				query: testCase.query,
				expectedRecipes: testCase.expectedRecipes,
				error: String(error.message ?? error),
			});
		}

		fs.writeFileSync(outPath, JSON.stringify(results, null, 2), "utf-8");
		await sleep(5000);
	}

	const contextRelevantCount = results.filter(function (r) { return r.contextRelevant; }).length;
	const scoredResults = results.filter(function (r) { return r.judgement && typeof r.judgement.score === "number"; });
	const averageScore = scoredResults.length === 0 ? 0 : scoredResults.reduce(function (sum, r) { return sum + r.judgement.score; }, 0) / scoredResults.length;
	const hallucinationCount = results.filter(function (r) { return r.judgement && r.judgement.hallucination_detected === true; }).length;

	console.log("\n=== ÖSSZEGZÉS ===");
	console.log(`Context relevance: ${contextRelevantCount}/${results.length}`);
	console.log(`Átlagos LLM-judge pontszám: ${averageScore.toFixed(2)} / 3 (${scoredResults.length} kiértékelt tesztesetből)`);
	console.log(`Hallucináció-gyanús válaszok: ${hallucinationCount}/${results.length}`);
	console.log(`Mentve: ${outPath}`);

	await sql.end();
}

main().catch(async function (error)
{
	console.error(error);
	await sql.end();
	process.exit(1);
});
