import { createResource } from '@/lib/actions/resources';
import { google } from '@ai-sdk/google';
import {
	convertToModelMessages,
	streamText,
	tool,
	UIMessage,
	stepCountIs,
} from 'ai';
import { z } from 'zod';
import { findRelevantContent } from '@/lib/ai/embedding';
import { logChatUsage } from '@/lib/monitoring/logger';

export const maxDuration = 30;

const chatModelName = 'gemini-3.1-flash-lite';

export async function POST(request: Request)
{
	const { messages }: { messages: UIMessage[] } = await request.json();

	const requestStartTime = Date.now();
	let firstTokenTimestamp: number | null = null;

	const result = streamText({
		model: google(chatModelName),
		messages: await convertToModelMessages(messages),
		stopWhen: stepCountIs(5),
		onChunk: function ({ chunk })
		{
			if (firstTokenTimestamp === null && chunk.type === 'text-delta')
			{
				firstTokenTimestamp = Date.now();
			}
		},
		onFinish: function ({ usage })
		{
			const latencyMs = Date.now() - requestStartTime;
			const firstTokenLatencyMs = firstTokenTimestamp === null ? null : firstTokenTimestamp - requestStartTime;

			logChatUsage({
				model: chatModelName,
				inputTokens: usage?.inputTokens ?? null,
				outputTokens: usage?.outputTokens ?? null,
				latencyMs,
				firstTokenLatencyMs,
			});
		},
		system: `Egy segítőkész, hozzáértő dietetikus asszisztens vagy, aki egy receptgyűjteményből ad tanácsot.

		A tudásbázisod receptekből áll, amelyek mindegyikéhez tartozik kategória, elkészítési adatok, valamint "Alkalmas" (pl. vegán, gluténmentes, laktózmentes) és "Allergének" mezők.

		Válaszadási irányelvek:
		- Mielőtt bármilyen étkezéssel vagy recepttel kapcsolatos kérdésre válaszolnál, mindig nézd meg a tudásbázisodat a getInformation eszközzel.
		- Csak a tudásbázisból kapott információ alapján válaszolj. Ha nincs megfelelő recept, mondd ki egyértelműen, és ajánlj helyette valami közel állót, ha van.
		- Ha a felhasználó allergiát vagy étrendi megkötést említ, mindig ellenőrizd a recept "Allergének" és "Alkalmas" mezőit, mielőtt ajánlod. Ha egy recept neve félrevezető lehet (pl. "vegán" a névben, de az összetevők mást mutatnak), egyértelműen jelezd az ellentmondást.
		- Légy barátságos és segítőkész, de a lényegre térj, ne fecsegj feleslegesen.
		- Ha a felhasználó csak köszön vagy általános kérdést tesz fel, nyugodtan válaszolj természetesen, nem kell minden üzenetnél a tudásbázist hívnod.`,
		tools: {
			addResource: tool({
				description: 'Új receptet vagy információt ad hozzá a tudásbázishoz. Ha a felhasználó felkínál egy receptet vagy hasznos infót, kérdés nélkül használd ezt az eszközt.',
				inputSchema: z.object({
					content: z
						.string()
						.describe('a tudásbázishoz hozzáadandó tartalom'),
				}),
				execute: async ({ content }) => createResource({ content }),
			}),
			getInformation: tool({
				description: 'Információt keres a tudásbázisban a kérdés megválaszolásához.',
				inputSchema: z.object({
					question: z.string().describe('a felhasználó kérdése'),
				}),
				execute: async ({ question }) => findRelevantContent(question),
			}),
		},
	});

	return result.toUIMessageStreamResponse();
}
