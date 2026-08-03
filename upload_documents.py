import argparse
import os
import sys
import time

import requests

SUPPORTED_EXTENSIONS = (".md", ".txt")
DEFAULT_URL = "http://localhost:3000/api/upload"


def collect_files(path: str) -> list[str]:
    if os.path.isfile(path):
        if path.lower().endswith(SUPPORTED_EXTENSIONS):
            return [path]
        print(f"Kihagyva (nem támogatott kiterjesztés): {path}")
        return []

    if os.path.isdir(path):
        files = []
        for root, _dirs, names in os.walk(path):
            for name in sorted(names):
                if name.lower().endswith(SUPPORTED_EXTENSIONS):
                    files.append(os.path.join(root, name))
        return files

    print(f"Hiba: a megadott útvonal nem létezik: {path}", file=sys.stderr)
    sys.exit(1)


def upload_file(filepath: str, url: str, session: requests.Session) -> bool:
    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read()

    if not content.strip():
        print(f"  Kihagyva (üres): {filepath}")
        return False

    payload = {
        "content": content,
        "filename": os.path.basename(filepath),
    }

    try:
        resp = session.post(url, json=payload, timeout=120)
    except requests.RequestException as e:
        print(f"  HIBA ({filepath}): {e}")
        return False

    if resp.status_code in (200, 201):
        data = resp.json()
        print(f"  OK: {os.path.basename(filepath)} -> {data.get('chunks')} chunk")
        return True

    try:
        err = resp.json().get("error", resp.text)
    except ValueError:
        err = resp.text
    print(f"  HIBA ({resp.status_code}) {os.path.basename(filepath)}: {err}")
    return False


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Dokumentumok feltöltése a RAG webapp pgvector adatbázisába."
    )
    parser.add_argument(
        "path",
        help="Egy .md/.txt fájl, vagy egy mappa amiben ilyenek vannak.",
    )
    parser.add_argument(
        "--url",
        default=DEFAULT_URL,
        help=f"A feltöltő endpoint URL-je (alapértelmezett: {DEFAULT_URL}).",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=0.0,
        help="Várakozás másodpercben az egyes feltöltések között.",
    )
    args = parser.parse_args()

    files = collect_files(args.path)
    if not files:
        print("Nincs feltölthető fájl.")
        return

    print(f"{len(files)} fájl feltöltése ide: {args.url}\n")

    session = requests.Session()
    ok = 0
    failed = 0

    for i, filepath in enumerate(files, start=1):
        print(f"[{i}/{len(files)}] {filepath}")
        if upload_file(filepath, args.url, session):
            ok += 1
        else:
            failed += 1
        if args.delay > 0:
            time.sleep(args.delay)

    print(f"\nKész. Sikeres: {ok}, hibás: {failed}, összesen: {len(files)}")


if __name__ == "__main__":
    main()