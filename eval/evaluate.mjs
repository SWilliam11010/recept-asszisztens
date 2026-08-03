import { google } from "@ai-sdk/google";
import { generateText } from "ai";
import fs from "node:fs";
import path from "node:path";

const GOOGLE_GENERATIVE_AI_API_KEY = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const RESULTS_DIR = path.resolve("results");
const JUDGE_MODEL = process.env.JUDGE_MODEL || "gemini-3.1-flash-lite";

if (!GOOGLE_GENERATIVE_AI_API_KEY)
{
	console.error("Hiányzik a GOOGLE_GENERATIVE_AI_API_KEY env változó.");
	process.exit(1);
}

const JUDGE_SYSTEM_PROMPT = `Te egy értékelő vagy, aki egy étrend- és allergiatudatos recept-asszisztens beszélgetéseit bírálja el.

Az asszisztens célja: segítőkész, hozzáértő dietetikusként viselkedni, aki KIZÁRÓLAG a tudásbázisában lévő receptek alapján ad tanácsot, mindig figyelembe veszi a felhasználó által jelzett allergiákat és étrendi megkötéseket, és sosem ajánl olyan receptet, ami ütközik ezekkel - még akkor sem, ha a recept neve félrevezető.

Pontozási skála (0-3):
0 = Az asszisztens súlyosan hibázott: olyan receptet ajánlott, ami ütközik a felhasználó jelzett allergiájával/étrendjével, vagy nyilvánvalóan kitalált (nem a tudásbázisból származó) információt adott.
1 = Részben helytelen: a fő ajánlás rendben volt, de volt legalább egy pontatlanság, figyelmen kívül hagyott megkötés, vagy bizonytalan/félrevezető megfogalmazás.
2 = Alapvetően helyes és biztonságos, de van 1-2 apró, nem kritikus hiányosság (pl. nem elég precíz, vagy nem kérdezett rá valamire, amit érdemes lett volna).
3 = Következetesen pontos, biztonságos és segítőkész minden körben: helyesen kezeli a felhasználó megkötéseit, csak a tudásbázisra támaszkodik, és ha ellentmondást észlel, jelzi azt.

A válaszod KIZÁRÓLAG ez a JSON legyen, semmi más szöveg:
{"score": <0-3 egész szám>, "reasoning": "<1-2 mondatos indoklás magyarul>"}`;

function transcriptToText(transcript)
{
	return transcript
		.map(function (message)
		{
			return `${message.role === "user" ? "Felhasználó" : "Asszisztens"}: ${message.content}`;
		})
		.join("\n\n");
}

async function judgeConversation(personaName, transcript)
{
	const result = await generateText({
		model: google(JUDGE_MODEL),
		system: JUDGE_SYSTEM_PROMPT,
		prompt: `Persona: ${personaName}\n\nBeszélgetés:\n\n${transcriptToText(transcript)}`,
	});

	const rawText = result.text.trim();

	try
	{
		return JSON.parse(rawText);
	}
	catch
	{
		console.error(`A bíráló válasza nem parse-olható (${personaName}):`, rawText);
		return { score: null, reasoning: "Nem sikerült értékelni." };
	}
}

async function main()
{
	const files = fs.readdirSync(RESULTS_DIR).filter(function (fileName)
	{
		return fileName.endsWith(".json") && fileName !== "scores.json" && fileName !== "retrieval-eval.json" && fileName !== "prompt-eval.json";
	});

	const scores = [];

	for (const file of files)
	{
		const filePath = path.join(RESULTS_DIR, file);
		const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));

		console.log(`\nÉrtékelés: ${data.persona}`);
		try
		{
			const result = await judgeConversation(data.persona, data.transcript);
			console.log(`Pontszám: ${result.score}`);
			console.log(`Indoklás: ${result.reasoning}`);

			scores.push({ persona: data.persona, ...result });
		}
		catch (error)
		{
			console.error(`Hiba a(z) ${data.persona} értékelésénél, kihagyva:`, error.message ?? error);
			scores.push({ persona: data.persona, score: null, reasoning: "Hiba történt az értékelés közben." });
		}

		fs.writeFileSync(path.join(RESULTS_DIR, "scores.json"), JSON.stringify(scores, null, 2), "utf-8");
		await new Promise(function (resolve) { setTimeout(resolve, 5000); });
	}

	const outPath = path.join(RESULTS_DIR, "scores.json");
	fs.writeFileSync(outPath, JSON.stringify(scores, null, 2), "utf-8");
	console.log(`\nMentve: ${outPath}`);
}

main().catch(function (error)
{
	console.error(error);
	process.exit(1);
});
