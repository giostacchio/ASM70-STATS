#!/usr/bin/env python3
"""Sincronizza le classifiche FIP dei gironi F-M, prima fase U14 Lombardia.

Il dato ufficiale resta sul portale FIP. Questo script ne pubblica una copia
di sola lettura per il sito statico ASM70, senza alterare la Live Stat.
In caso di errore di rete o di formato non modifica l'ultima copia valida.
"""

import html
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

OUT = Path(__file__).resolve().parents[1] / "U14" / "classifiche-gironi-fip.json"

# Codici FIP verificati per la prima fase del 2026/27. Non sono i gironi Silver.
GROUPS = (
    ("F", 85645, "PBG", "Bassa Bergamasca e Adda", 6),
    ("G", 85646, "PBG", "Bergamo", 5),
    ("H", 85647, "PBG", "Meratese e Adda", 6),
    ("I", 85648, "PBG", "Sondrio e Lecco", 5),
    ("J", 85649, "PBG", "Monza e Brianza", 6),
    ("K", 85650, "PBG", "Brianza", 6),
    ("L", 85651, "PVA", "Lecco e Como", 5),
    ("M", 85652, "PVA", "Como e hinterland", 6),
)


def url_for(group_id, office):
    return "https://fip.it/risultati/?" + urlencode(
        {
            "group": "campionati-regionali",
            "regione_codice": "LO",
            "comitato_codice": office,
            "sesso": "M",
            "codice_campionato": "U14S/M",
            "codice_fase": "1",
            "codice_girone": group_id,
            "codice_ar": "0",
            "giornata": "5",
        }
    )


def clean(value):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", value)).split())


def parse_standings(source, group, expected):
    ranking = re.search(
        r'<div\s+class=["\']results-tab results-ranking-full["\'][^>]*>(.*?)</table>',
        source, re.S | re.I,
    )
    if not ranking:
        raise ValueError(f"Girone {group}: tabella FIP assente")
    body = re.search(r"<tbody[^>]*>(.*?)</tbody>", ranking.group(1), re.S | re.I)
    if not body:
        raise ValueError(f"Girone {group}: righe FIP assenti")

    teams = []
    for row in re.findall(r"<tr(?:\s[^>]*)?>(.*?)</tr>", body.group(1), re.S | re.I):
        cells = re.findall(r"<td(?:\s[^>]*)?>(.*?)</td>", row, re.S | re.I)
        if len(cells) != 8:
            continue  # Le righe espandibili di FIP non sono squadre.
        values = [clean(cell) for cell in cells]
        if not values[0].isdigit() or not all(v.isdigit() for v in values[2:]):
            continue
        team = dict(zip(
            ("posizione", "squadra", "punti", "giocate", "vinte", "perse", "pf", "ps"),
            values,
        ))
        for field in ("posizione", "punti", "giocate", "vinte", "perse", "pf", "ps"):
            team[field] = int(team[field])
        teams.append(team)

    names = [t["squadra"] for t in teams]
    if (len(teams) != expected or not all(names) or len(set(names)) != expected
            or any(t["giocate"] != t["vinte"] + t["perse"] for t in teams)
            or sorted(t["posizione"] for t in teams) != list(range(1, expected + 1))):
        raise ValueError(f"Girone {group}: classifica incompleta o incoerente ({len(teams)} righe)")
    if group == "I" and not any("MORBEGNO 70" in name.upper() for name in names):
        raise ValueError("Girone I: Morbegno non trovato, possibile pagina errata")
    return teams


def get_group(config):
    letter, group_id, office, area, expected = config
    url = url_for(group_id, office)
    request = Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; ASM70-U14-FIP/1.0; +https://github.com/giostacchio/ASM70-STATS)",
        "Accept-Language": "it-IT,it;q=0.9",
    })
    with urlopen(request, timeout=40) as response:
        source = response.read().decode("utf-8")
    teams = parse_standings(source, letter, expected)
    print(f"Girone {letter}: {len(teams)} squadre, prima {teams[0]['squadra']}")
    return {
        "girone": letter, "area": area, "comitato": office,
        "fip_id": group_id, "url": url, "teams": teams,
    }


def main():
    # Due richieste simultanee per non sovraccaricare il portale federale.
    with ThreadPoolExecutor(max_workers=2) as pool:
        groups = list(pool.map(get_group, GROUPS))

    now = datetime.now(timezone.utc)
    payload = {
        "source": "FIP", "stagione": "2026/27", "fase": "Qualificazione",
        "updated_at": now.isoformat(timespec="seconds"),
        "groups": groups,
    }
    if OUT.exists():
        previous = json.loads(OUT.read_text(encoding="utf-8"))
        if previous.get("groups") == groups and not previous.get("seed"):
            checked = previous.get("updated_at")
            try:
                age = now - datetime.fromisoformat(checked.replace("Z", "+00:00"))
                if age.total_seconds() < 12 * 3600:
                    print("Classifiche invariate; copia già verificata di recente")
                    return
            except (TypeError, AttributeError, ValueError):
                pass
    # Scrive soltanto dopo che tutti gli otto gironi sono stati verificati.
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Sincronizzazione FIP completata:", OUT)


if __name__ == "__main__":
    main()
