import re

replacements = {
    "src/shared/locales/it.ts": "Credenziali API di Telegram non configurate. Usa il pulsante \u00abInserisci credenziali API\u00bb qui sotto.",
    "src/shared/locales/en.ts": "Telegram API credentials are not configured. Use the \u201cEnter API credentials\u201d button below.",
}

for path, text in replacements.items():
    source = open(path, encoding="utf-8").read()
    new_source, count = re.subn(r"('error\.E_NO_API_KEY':\s*)'[^']*'", lambda m: m.group(1) + "'" + text.replace("'", "\\'") + "'", source, count=1)
    if count != 1:
        raise SystemExit(f"pattern not found in {path}")
    open(path, "w", encoding="utf-8").write(new_source)
    print(f"patched {path}")
