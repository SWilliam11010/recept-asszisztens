# Evaluation eredmények

Ez a dokumentum a recept-asszisztens háromszintű evaluation framework-jének eredményeit foglalja össze: a RAG-szintű, a prompt-szintű és az alkalmazás-szintű kiértékelést, valamint a monitoring adatokat.

## 1. RAG-szintű eval

A retrieval minőségét 24 tesztesettel mértem, két chunking stratégián (recept-szintű és fixed-size), valamint két embedding dimenzión (1536 és 768).

### Chunking stratégia összehasonlítás

| Stratégia | Precision | Recall | MRR |
|---|---|---|---|
| Recept-szintű (`##` chunking, 60 chunk) | 0.365 | 1.000 | 1.000 |
| Fixed-size (350 karakter, 50 átfedés, 181 chunk) | 0.875 | 1.000 | 1.000 |

A nyers precision szám alapján a fixed-size stratégia jobbnak tűnik, de ez torzított mérés. Egy átlagos recept 2-3 fixed-size chunkra esik szét, így egy releváns recept több "találatként" jelenik meg a top-4-ben, mesterségesen megnövelve a precisiont. A recall és az MRR mindkét stratégiánál 1.000, vagyis mindkettő mindig megtalálta a helyes választ, mindig a legjobb helyen.

Éles rendszerben a recept-szintű chunkinget választottam, mert garantáltan együtt tartja a recept hozzávalóit és a hozzá tartozó "Alkalmas"/"Allergének" metaadatot. Ez kritikus a félrevezető nevű ("csapda") receptek helyes kezeléséhez: ha egy chunk közepén elválna a hozzávalólista a metaadattól, a modell téves következtetést vonhatna le egy allergénről.

### Embedding dimenzió összehasonlítás

| Dimenzió | Recept-szintű precision | Fixed-size precision | Recall | MRR |
|---|---|---|---|---|
| 1536 | 0.365 | 0.875 | 1.000 | 1.000 |
| 768 | 0.365 | 0.865 | 1.000 | 1.000 |

A dimenziócsökkentés (1536-ról 768-ra, tehát a vektor méretének felére csökkentése) gyakorlatilag nem rontott a minőségen. A recall és az MRR változatlan maradt, a precision-differencia (0.875 vs 0.865) a mérés szórásán belül van. Ez azt jelenti, hogy a 768 dimenziós beállítás azonos minőség mellett kisebb tárhelyet foglal és gyorsabb similarity-számítást tesz lehetővé, tehát érdemes megfontolni élesben.

## 2. Prompt-szintű eval

16 egyfordulós tesztesettel vizsgáltam a válaszok pontosságát öt kategóriában: alap kérések (5), félrevezető nevű "csapda" receptek (5), hiányos metaadatú recept kezelése (1), nem létező kérések (3) és önmagában ellentmondásos kérések (2).

**Eredmény:** context relevance 16/16, átlagos LLM-judge pontszám 2.88/3, hallucináció-gyanús válasz 1/16.

Az egyetlen hibás eset (p01, csicseriborsós currykérés) az asszisztens a "Kókusztejes Zöldségcurry" receptről tévesen állította, hogy tartalmaz csicseriborsót, holott ez nem szerepel a hozzávalók között. Ez saját kiegészítés volt a modell részéről, nem a tudásbázisból származó adat.

A tesztesetek ground truth-ját menet közben egyszer javítanom kellett: a p04 tesztesetnél eredetileg csak két elvárt receptet adtam meg, de a rendszer helyesen egy harmadikat is megtalált, ami valójában szintén megfelelt a kritériumoknak. Ez rámutat, hogy a ground truth validálása is a folyamat része, nem csak a rendszer válaszainak ellenőrzése.

## 3. Alkalmazás-szintű eval

10 persona, mindegyik többfordulós beszélgetést szimulálva: gondos allergiás felhasználó, bizonytalan kezdő szakács, több egyidejű étrendi megkötéssel élő felhasználó, sietős felhasználó, laktózérzékeny felhasználó, keto diétát követő felhasználó, desszertet kereső felhasználó, kisgyerekes szülő, haladó gourmet, és költségtudatos felhasználó.

**Eredmény:** 9/10 persona 3/3 pontszámot kapott az LLM-as-a-judge kiértékeléstől. Átlagpontszám: 2.8/3.

Az egyetlen kivétel a sietős felhasználó personája volt (1/3): a beszélgetés végén az asszisztens saját kútfőből talált ki egy receptet (almaturmix), ami nem szerepelt a tudásbázisban. A javaslat önmagában biztonságos volt, de nem a tudásbázisra épült.

### Visszatérő limitáció

Mind a prompt-szintű (p01), mind az alkalmazás-szintű (sietős felhasználó) evalban megjelent ugyanaz a mintázat: az asszisztens a rendszerprompt szigorú "csak a tudásbázisra támaszkodj" utasítása ellenére időnként kiegészíti a választ saját, általános tudásból. Ez főleg akkor fordul elő, amikor nincs pontos találat a tudásbázisban, vagy a felhasználó gyors, tömör választ vár. Ez egy valódi, konzisztensen megjelenő korlátja a rendszernek, nem egyszeri véletlen hiba. A rendszerprompt további szigorítása (például explicit tiltás a tudásbázison kívüli receptajánlásra, még segítő szándékkal is) csökkenthetné ezt a kockázatot, de ez a jelenlegi verzióban nincs megoldva.

### Pozitív megfigyelés

A gondos, allergiás felhasználó personájánál az asszisztens magától felhívta a figyelmet a keresztszennyeződés kockázatára is, ami nem szerepel a tudásbázisban, de hasznos, biztonságtudatos kiegészítés volt a felhasználó számára.

## 4. Monitoring

A rendszer minden chat- és embedding-hívást naplóz (`logs/usage-log.jsonl`): modell, tokenhasználat, becsült költség, teljes válaszidő és az első token megérkezéséig eltelt idő.

Minta mérés (4 chat hívás, 4 embedding hívás):

| Művelet | Hívások | Összes token | Becsült költség | Átlagos válaszidő |
|---|---|---|---|---|
| Chat (gemini-3.1-flash-lite) | 4 | 36 906 | $0.011507 | 3198 ms |
| Embedding (gemini-embedding-001) | 4 | - | - | 399 ms |

A chat hívásoknál az átlagos idő az első tokenig 1863 ms volt.

Az árazás valós, publikus API-árakon alapul: gemini-3.1-flash-lite esetén $0.25/millió input token és $1.50/millió output token, gemini-embedding-001 esetén $0.15/millió input token.

### Technikai korlát a fejlesztés során

A Gemini API free tier limitjei szigorúbbak, mint elsőre gondoltam volna: az embedding modellnél 100 kérés/perc, de a válaszgeneráló modellnél mindössze 15 kérés/perc. Emiatt minden eval scriptbe tudatos várakozást (throttling) kellett beépítenem a hívások közé, hogy elkerüljem a kvótahibákat.

## Összegzés

A rendszer mindhárom eval szinten erős eredményt mutat: a retrieval mindig megtalálja a helyes receptet (recall és MRR egyaránt 1.000), a prompt-szintű pontosság 2.88/3, az alkalmazás-szintű pontosság 2.8/3. A fő azonosított limitáció egy konzisztensen visszatérő mintázat, amikor az asszisztens a szigorú RAG-elvhűség helyett saját tudásból egészíti ki a választ - ez dokumentált, ismert korlát, nem elrejtett hiba.
