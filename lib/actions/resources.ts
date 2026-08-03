'use server';

import {
	NewResourceParams,
	insertResourceSchema,
	resources,
	embeddings,
} from '@/lib/db/schema/resources';
import { db } from '../db';
import { generateEmbeddings } from '@/lib/ai/embedding';

export async function createResource(input: NewResourceParams): Promise<string>
{
	try
	{
		const { content } = insertResourceSchema.parse(input);

		const [resource] = await db
			.insert(resources)
			.values({ content })
			.returning();

		const embeddingsData = await generateEmbeddings(content);
		await db.insert(embeddings).values(
			embeddingsData.map(function (embedding)
			{
				return {
					resourceId: resource.id,
					content: embedding.content,
					embedding: embedding.embedding,
				};
			}),
		);

		return 'A tartalom sikeresen hozzáadva a tudásbázishoz.';
	}
	catch (error)
	{
		if (error instanceof Error)
		{
			return error.message.length > 0 ? error.message : 'Hiba történt, próbáld újra.';
		}
		return 'Hiba történt, próbáld újra.';
	}
}