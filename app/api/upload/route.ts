import { db } from '@/lib/db';
import { resources, embeddings } from '@/lib/db/schema/resources';
import { generateDocumentEmbeddings } from '@/lib/ai/embedding';
import { z } from 'zod';

export const maxDuration = 60;

const uploadSchema = z.object({
  content: z.string().min(1, 'content must not be empty'),
  filename: z.string().optional(),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { error: 'Invalid JSON body.' },
      { status: 400 },
    );
  }

  const parsed = uploadSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Validation failed.', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { content, filename } = parsed.data;

  try {
    const [resource] = await db
      .insert(resources)
      .values({ content })
      .returning();

    const embeddingsData = await generateDocumentEmbeddings(content);

    if (embeddingsData.length === 0) {
      return Response.json(
        {
          error: 'No chunks could be generated from the document.',
          resourceId: resource.id,
        },
        { status: 422 },
      );
    }

    await db.insert(embeddings).values(
      embeddingsData.map((e) => ({
        resourceId: resource.id,
        content: e.content,
        embedding: e.embedding,
      })),
    );

    return Response.json(
      {
        success: true,
        resourceId: resource.id,
        filename: filename ?? null,
        chunks: embeddingsData.length,
      },
      { status: 201 },
    );
  } catch (e) {
    const message =
      e instanceof Error && e.message.length > 0
        ? e.message
        : 'Unknown error while processing the document.';
    return Response.json({ error: message }, { status: 500 });
  }
}