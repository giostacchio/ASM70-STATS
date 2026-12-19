"""Controlli senza rete per il parser delle classifiche FIP U14."""

import unittest
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError, URLError
from urllib.request import Request

from update_fip_gironi_u14 import fetch_source, parse_standings, url_for


def page_with_teams(count=5, invalid=False):
    rows = []
    for i in range(count):
        name = "Zetabi srl MORBEGNO 70" if i == 1 else f"SQUADRA {i + 1}"
        fields = [str(i + 1), name, "8", "7", "4", "3", "440", "490"]
        if invalid and i == 0:
            fields[4] = "5"  # Vittorie + sconfitte non uguale a gare.
        cells = "".join(f"<td>{field}</td>" for field in fields)
        rows.append(f"<tr>{cells}</tr>")
        rows.append('<tr><td>Dettagli della squadra</td><td>Telefono</td></tr>')
    return (
        '<div class="results-tab results-ranking-full"><table>'
        '<thead><tr><th>Classifica</th></tr></thead>'
        '<tbody>' + "".join(rows) + '</tbody></table></div>'
    )


class StandingsParserTest(unittest.TestCase):
    def test_five_teams_with_expanded_rows(self):
        teams = parse_standings(page_with_teams(), "I", 5)
        self.assertEqual(len(teams), 5)
        self.assertEqual(teams[1]["squadra"], "Zetabi srl MORBEGNO 70")
        self.assertEqual(teams[0]["giocate"], 7)

    def test_six_teams(self):
        teams = parse_standings(page_with_teams(6), "H", 6)
        self.assertEqual(len(teams), 6)

    def test_incomplete_group_fails_without_saving(self):
        with self.assertRaises(ValueError):
            parse_standings(page_with_teams(4), "I", 5)

    def test_malformed_record_is_rejected(self):
        with self.assertRaises(ValueError):
            parse_standings(page_with_teams(invalid=True), "I", 5)

    def test_wrong_group_is_rejected(self):
        with self.assertRaises(ValueError):
            parse_standings(page_with_teams().replace("MORBEGNO 70", "CIVATESE"), "I", 5)

    def test_links_use_the_correct_fip_committee(self):
        self.assertIn("comitato_codice=PVA", url_for(85651, "PVA"))
        self.assertIn("codice_girone=85651", url_for(85651, "PVA"))


class RetryTest(unittest.TestCase):
    def setUp(self):
        self.request = Request("https://fip.it/risultati/")

    @patch("update_fip_gironi_u14.time.sleep")
    @patch("update_fip_gironi_u14.urlopen")
    def test_timeout_then_success(self, opening, sleep):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = b"valid source"
        opening.side_effect = [URLError(TimeoutError("timeout")), response]
        self.assertEqual(fetch_source(self.request, "F"), "valid source")
        self.assertEqual(opening.call_count, 2)
        sleep.assert_called_once_with(5)

    @patch("update_fip_gironi_u14.time.sleep")
    @patch("update_fip_gironi_u14.urlopen")
    def test_repeated_timeout_fails(self, opening, sleep):
        opening.side_effect = URLError(TimeoutError("timeout"))
        with self.assertRaises(URLError):
            fetch_source(self.request, "F")
        self.assertEqual(opening.call_count, 3)
        self.assertEqual([x.args[0] for x in sleep.call_args_list], [5, 15])

    @patch("update_fip_gironi_u14.time.sleep")
    @patch("update_fip_gironi_u14.urlopen")
    def test_permanent_http_error_does_not_retry(self, opening, sleep):
        opening.side_effect = HTTPError(self.request.full_url, 404, "Not Found", None, None)
        with self.assertRaises(HTTPError):
            fetch_source(self.request, "F")
        self.assertEqual(opening.call_count, 1)
        sleep.assert_not_called()


if __name__ == "__main__":
    unittest.main()
