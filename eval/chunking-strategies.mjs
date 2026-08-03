export function chunkBySection(documentText)
{
	const recipeBlocks = documentText.split(/\n(?=## )/);
	const chunks = [];

	for (const block of recipeBlocks)
	{
		const trimmedBlock = block.trim();
		if (trimmedBlock === '') continue;

		const numberMatch = trimmedBlock.match(/^##\s+(\d+)\./);
		const recipeNumber = numberMatch ? Number(numberMatch[1]) : null;

		chunks.push({
			content: trimmedBlock,
			relevantRecipes: recipeNumber === null ? [] : [recipeNumber],
		});
	}

	return chunks;
}

export function chunkByFixedSize(documentText, chunkSize, overlapSize)
{
	const recipeRanges = [];
	const headingPattern = /\n(?=## )/g;
	let previousIndex = 0;
	let match;

	const rawBlocks = documentText.split(/\n(?=## )/);
	let cursor = 0;
	for (const block of rawBlocks)
	{
		const startIndex = documentText.indexOf(block, cursor);
		const endIndex = startIndex + block.length;
		const numberMatch = block.trim().match(/^##\s+(\d+)\./);
		const recipeNumber = numberMatch ? Number(numberMatch[1]) : null;
		if (recipeNumber !== null)
		{
			recipeRanges.push({ recipeNumber, startIndex, endIndex });
		}
		cursor = endIndex;
	}

	const chunks = [];
	let position = 0;

	while (position < documentText.length)
	{
		const chunkEnd = Math.min(position + chunkSize, documentText.length);
		const chunkText = documentText.slice(position, chunkEnd).trim();

		if (chunkText !== '')
		{
			const relevantRecipes = recipeRanges
				.filter(function (range)
				{
					return range.startIndex < chunkEnd && range.endIndex > position;
				})
				.map(function (range)
				{
					return range.recipeNumber;
				});

			chunks.push({ content: chunkText, relevantRecipes });
		}

		if (chunkEnd >= documentText.length) break;
		position = chunkEnd - overlapSize;
	}

	return chunks;
}
