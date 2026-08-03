import { personas } from "./personas.mjs";
import { google } from "@ai-sdk/google";
import { generateText } from "ai";
import fs from "node:fs";
import path from "node:path";

const GOOGLE_GENERATIVE_AI_API_KEY = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const ASSISTANT_ENDPOINT = process.env.ASSISTANT_ENDPOINT || "http://localhost:3000/api/chat";
const MAX_TURNS = Number(process.env.MAX_TURNS || 4);
const SIMULATOR_MODEL = process.env.SIMULATOR_MODEL || "gemini-3.1-flash-lite";

if (!GOOGLE_GENERATIVE_AI_API_KEY)
{
	console.error("Hiányzik a GOOGLE_GENERATIVE_AI_API_KEY env változó.");
	process.exit(1);
}

function toPersonaPerspective(history)
{
	return history.map(function (message)
	{
		return {
			role: message.role === "user" ? "assistant" : "user",
			content: message.content,
		};
	});
}

async function generateUserTurn(persona, history)
{
	const conversationHistory = history.length
		? toPersonaPerspective(history)
		: [{ role: "user", content: "(Kezdj bele a beszélgetésbe a céloddal összhangban.)" }];

	const result = await generateText({
		model: google(SIMULATOR_MODEL),
		system: persona.systemPrompt,
		messages: conversationHistory,
	});

	return result.text.trim();
}

function toUIMessages(history)
{
	return history.map(function (message, index)
	{
		return {
			id: String(index),
			role: message.role,
			parts: [{ type: "text", text: message.content }],
		};
	});
}

async function callAssistant(history)
{
	const response = await fetch(ASSISTANT_ENDPOINT, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ messages: toUIMessages(history) }),
	});

	if (!response.ok || !response.body)
	{
		throw new Error(`Asszisztens végpont hiba: ${response.status}`);
	}

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let fullText = "";
	let buffer = "";
	let rawOutput = "";

	while (true)
	{
		const { done, value } = await reader.read();
		if (done) break;
		const chunk = decoder.decode(value, { stream: true });
		rawOutput += chunk;
		buffer += chunk;

		const lines = buffer.split("\n");
		buffer = lines.pop() ?? "";

		for (const line of lines)
		{
			if (!line.startsWith("data:")) continue;
			const payload = line.slice(5).trim();
			if (payload === "[DONE]" || payload === "") continue;
			try
			{
				const event = JSON.parse(payload);
				if (event.type === "text-delta" && typeof event.delta === "string")
				{
					fullText += event.delta;
				}
			}
			catch
			{
				continue;
			}
		}
	}

	if (!fullText)
	{
		console.log("--- NYERS ASSZISZTENS VÁLASZ (debug) ---");
		console.log(rawOutput);
		console.log("--- VÉGE ---");
	}

	return fullText;
}

function sleep(milliseconds)
{
	return new Promise(function (resolve) { setTimeout(resolve, milliseconds); });
}

async function runSimulation(persona)
{
	const history = [];

	for (let turn = 0; turn < MAX_TURNS; turn++)
	{
		const userMessage = await generateUserTurn(persona, history);
		history.push({ role: "user", content: userMessage });

		await sleep(5000);

		const assistantReply = await callAssistant(history);
		history.push({ role: "assistant", content: assistantReply });

		console.log(`[${persona.id}] felhasználó: ${userMessage}`);
		console.log(`[${persona.id}] asszisztens: ${assistantReply}`);

		await sleep(8000);
	}

	return history;
}

async function main()
{
	const outDir = path.resolve("results");
	fs.mkdirSync(outDir, { recursive: true });

	for (const persona of personas)
	{
		console.log(`\n=== Szimuláció indul: ${persona.name} ===`);
		try
		{
			const transcript = await runSimulation(persona);

			const outPath = path.join(outDir, `${persona.id}.json`);
			fs.writeFileSync(
				outPath,
				JSON.stringify({ persona: persona.id, goal: persona.goal, transcript }, null, 2),
				"utf-8",
			);
			console.log(`Mentve: ${outPath}`);
		}
		catch (error)
		{
			console.error(`Hiba a(z) ${persona.id} szimulációnál, kihagyva:`, error.message ?? error);
		}

		await sleep(10000);
	}
}

main().catch(function (error)
{
	console.error(error);
	process.exit(1);
});
