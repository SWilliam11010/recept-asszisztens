'use client';

import { useState } from 'react';

export function DocumentUpload()
{
	const [statusMessage, setStatusMessage] = useState<string | null>(null);
	const [isUploading, setIsUploading] = useState(false);

	async function handleFileSelected(event: React.ChangeEvent<HTMLInputElement>)
	{
		const selectedFile = event.target.files?.[0];
		if (!selectedFile)
		{
			return;
		}

		setIsUploading(true);
		setStatusMessage(null);

		try
		{
			const fileContent = await selectedFile.text();

			const response = await fetch('/api/upload', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ content: fileContent, filename: selectedFile.name }),
			});

			const data = await response.json();

			if (!response.ok)
			{
				setStatusMessage(`Hiba történt: ${data.error ?? 'ismeretlen hiba'}`);
			}
			else
			{
				setStatusMessage(`Sikeres feltöltés: ${selectedFile.name} (${data.chunks} chunk létrehozva)`);
			}
		}
		catch (error)
		{
			setStatusMessage('Hiba történt a feltöltés közben.');
		}
		finally
		{
			setIsUploading(false);
			event.target.value = '';
		}
	}

	return (
		<div className="fixed bottom-4 right-4 z-10 max-w-xs rounded-lg border border-gray-300 bg-white p-4 shadow-lg">
			<label htmlFor="document-upload-input" className="mb-2 block font-semibold">
				Dokumentum feltöltése a tudásbázisba
			</label>
			<input
				id="document-upload-input"
				type="file"
				accept=".md,.txt"
				onChange={handleFileSelected}
				disabled={isUploading}
				className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-gray-800 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-gray-700"
			/>
			{isUploading && <p className="mt-2 text-sm text-gray-500">Feltöltés folyamatban...</p>}
			{statusMessage && <p className="mt-2 text-sm">{statusMessage}</p>}
		</div>
	);
}
