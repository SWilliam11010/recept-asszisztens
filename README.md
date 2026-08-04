# Recept-asszisztens

Étrend- és allergiatudatos recept-ajánló asszisztens, RAG (Retrieval-Augmented Generation) architektúrával. A rendszer egy 60 receptet tartalmazó gyűjteményből dolgozik, figyelembe veszi a felhasználó által jelzett allergiákat és étrendi megkötéseket, és kizárólag a tudásbázisában található információ alapján válaszol.

## Architektúra

- **Felület és backend:** Next.js (App Router)
- **Adatbázis:** PostgreSQL, pgvector kiterjesztéssel, Drizzle ORM-mel kezelve
- **LLM:** Gemini 3.1 Flash Lite (válaszgeneráláshoz)
- **Embedding modell:** gemini-embedding-001, 1536 dimenzióra csonkolva
- **Chunking stratégia:** recept-szintű (minden recept egy chunk), a `##` markdown fejlécek mentén darabolva

A recept-szintű chunkinget az `eval/retrieval-eval.mjs` script eredményei alapján választottam a fixed-size (karakter alapú) chunking helyett. Bár a fixed-size stratégia nyers precision értéke magasabb volt, ez torzított mérés: egy recept több chunkra esik szét, így egy releváns találat több "találatként" is megjelenhet. A recall és az MRR mindkét stratégiánál 1.0 volt, a recept-szintű chunking pedig garantáltan együtt tartja a recept hozzávalóit és a hozzá tartozó allergén/diéta metaadatot, ami a hallucináció-mentes válaszadáshoz kritikus. Részletek az `eval/eval-jegyzetek.md` fájlban.

## Előfeltételek

- Node.js 22 vagy újabb
- Docker Desktop (a PostgreSQL + pgvector konténerhez)
- Gemini API kulcs ([Google AI Studio](https://aistudio.google.com))

## Telepítés

1. Klónozd a repót, és lépj be a mappába.

2. Telepítsd a függőségeket:
   ```bash
   npm install --legacy-peer-deps
   ```

3. Hozz létre egy `.env` fájlt a projekt gyökerében, a `.env.example` alapján:
   ```
   DATABASE_URL=postgres://postgres:postgres@localhost:5432/rag_starter
   GOOGLE_GENERATIVE_AI_API_KEY=a_saját_gemini_api_kulcsod
   ```

4. Indítsd el a PostgreSQL konténert:
   ```bash
   docker compose up -d
   ```

5. Futtasd le a migrációkat, hogy létrejöjjenek a táblák:
   ```bash
   npm run db:generate
   npm run db:migrate
   ```

6. Indítsd el a fejlesztői szervert:
   ```bash
   npm run dev
   ```
   Az alkalmazás elérhető lesz a `http://localhost:3000` címen.

## Receptek feltöltése

A receptgyűjtemény egyetlen markdown fájlban van (`receptek.md`), 60 recepttel. Minden recept tartalmaz kategóriát, elkészítési adatokat, valamint "Alkalmas" és "Allergének" mezőt.

Feltöltés a szerver futása közben, egy másik terminálból:
```bash
python upload_documents.py út/a/receptek.md
```

A szerver a feltöltött fájlt recept-szintű chunkokra bontja, beágyazza Gemini embeddinggel, és eltárolja a pgvector adatbázisban.

## Az asszisztens használata

A `http://localhost:3000` oldalon lehet kérdezni az asszisztenstől, például:
- "Kérek egy gluténmentes levest."
- "Mogyoróallergiás vagyok, milyen desszertet ajánlanál?"
- "Van vegán csirkés recept?" (ellentmondásos kérés, az asszisztens jelzi a problémát)

Az asszisztens csak a feltöltött receptek alapján válaszol, és felismeri, ha egy recept neve félrevezető a tényleges összetevőkhöz képest.

## Evaluation

A projekt háromszintű evaluation framework-öt tartalmaz, mindegyik az `eval/` mappában.

### RAG-szintű eval

```bash
cd eval
node --env-file=../.env retrieval-eval.mjs
```

24 tesztesettel méri a retrieval minőségét (precision, recall, MRR) két chunking stratégián (recept-szintű és fixed-size), valamint az `EMBEDDING_DIMENSIONS` környezeti változóval különböző embedding dimenziókon (1536 és 768) is tesztelhető.

### Prompt-szintű eval

```bash
node --env-file=../.env prompt-eval.mjs
```

16 egyfordulós tesztesettel méri a válaszok pontosságát, a kontextus-relevanciát és a hallucinációt. A tesztesetek lefedik az alap eseteket, a félrevezető nevű ("csapda") recepteket, egy hiányos metaadatú receptet, valamint a nem létező vagy önmagában ellentmondásos kéréseket.

### Alkalmazás-szintű eval

```bash
node --env-file=../.env simulate.mjs
node --env-file=../.env evaluate.mjs
```

Tíz különböző felhasználói persona többfordulós beszélgetését szimulálja, majd LLM-as-a-judge módszerrel értékeli a válaszok biztonságát és minőségét.

Az eredmények részletes összefoglalása és értelmezése a dokumentációban található.

## Monitoring

Minden chat- és embedding-hívás naplózásra kerül a `logs/usage-log.jsonl` fájlba (tokenhasználat, becsült költség, válaszidő, első token válaszideje). Az összesítést a következő paranccsal lehet lekérni:

```bash
node scripts/usage-summary.mjs
```

## Projektstruktúra

```
app/api/chat/route.ts        a chat végpont, Gemini-integrációval és monitoring naplózással
app/api/upload/route.ts      dokumentum feltöltési végpont
lib/ai/embedding.ts          chunking, embedding, retrieval logika
lib/actions/resources.ts     recept hozzáadása a tudásbázishoz
lib/monitoring/logger.ts     token- és költségnaplózás
eval/                        háromszintű evaluation framework
scripts/usage-summary.mjs    monitoring összesítő script
receptek.md                  a recept-korpusz
```

##Loom videó linkek

#Programról:
https://www.loom.com/share/83041a9e746249f084ad97e717267bce
#Felhasználói felületről:
https://www.loom.com/share/487e4f53a4d64d8ca3c8f78209c467f4
#Github link:
https://github.com/SWilliam11010/recept-asszisztens
