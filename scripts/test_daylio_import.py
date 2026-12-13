import base64
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

from daylio_import import normalize_backup


class DaylioImportTests(unittest.TestCase):
    def setUp(self):
        self.root = {
            "version": 15,
            "metadata": {"number_of_photos": 1},
            "customMoods": [
                {"id": 1, "predefined_name_id": 1, "custom_name": ""},
                {"id": 2, "predefined_name_id": 2, "custom_name": ""},
                {"id": 3, "predefined_name_id": 3, "custom_name": ""},
                {"id": 4, "predefined_name_id": 4, "custom_name": ""},
                {"id": 5, "predefined_name_id": 5, "custom_name": ""},
            ],
            "tag_groups": [{"id": 10, "name": "Health", "order": 0}],
            "tags": [
                {"id": 20, "id_tag_group": 10, "name": "Walk ", "icon": 99, "order": 0, "state": 0},
                {"id": 21, "id_tag_group": 10, "name": "Walk", "icon": 100, "order": 1, "state": 0},
            ],
            "dayEntries": [
                {"id": 30, "year": 2026, "month": 6, "day": 30, "hour": 23, "minute": 8, "timeZoneOffset": 25200000, "mood": 2, "tags": [20], "note": "kept", "note_title": ""}
            ],
            "goals": [{"goal_id": 40, "id_tag": 20, "name": "Walk", "repeat_type": 2, "repeat_value": 3, "state": 0, "order": 0}],
            "goalEntries": [{"id": 50, "goalId": 40, "year": 2026, "month": 7, "day": 1, "hour": 7, "minute": 5, "second": 0}],
        }

    def run_import(self, data, output):
        backup = output.parent / "test.daylio"
        with zipfile.ZipFile(backup, "w") as archive:
            archive.writestr("backup.daylio", base64.b64encode(json.dumps(data).encode()))
        return subprocess.run(
            [sys.executable, str(Path(__file__).with_name("daylio_import.py")),
             "--backup", str(backup), "--output", str(output)],
            capture_output=True, text=True, check=False,
        )

    def test_cli_prints_counts_and_saves_the_records_only_in_the_file(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "import.json"
            result = self.run_import(self.root, output)
            self.assertEqual(result.returncode, 0, result.stderr)
            summary = json.loads(result.stdout)
            payload = json.loads(output.read_text(encoding="utf-8"))
            for key in ("entries", "moods", "groups", "activities", "goals"):
                self.assertEqual(summary[key], len(payload[key]))
            self.assertEqual(summary["goalCompletions"], len(payload["completions"]))
            self.assertNotIn("completions", summary)
            self.assertNotIn("kept", result.stdout)
            self.assertEqual(payload["entries"][0]["legacyNote"], "kept")

    def test_cli_reports_bad_input_and_output_without_a_traceback(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "exists").mkdir()
            for data, output in [([], Path(folder) / "import.json"), (self.root, Path(folder) / "exists")]:
                with self.subTest(output=output):
                    result = self.run_import(data, output)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, "")
                    self.assertTrue(result.stderr.startswith("Import failed:"), result.stderr)
                    self.assertNotIn("Traceback", result.stderr)

    def test_collection_specific_month_conventions_and_duplicate_names(self):
        payload = normalize_backup(self.root)
        self.assertEqual(payload["entries"][0]["logicalDate"], "2026-07-30")
        self.assertEqual(payload["completions"][0]["logicalDate"], "2026-07-01")
        self.assertEqual(payload["activities"][0]["name"], "Walk")
        self.assertEqual(len(payload["activities"]), 2)
        self.assertEqual(payload["goals"][0]["targetPerWeek"], 3)
        self.assertEqual(payload["entries"][0]["timezoneOffsetMinutes"], 420)

    def test_csv_reconciliation_ignores_source_whitespace(self):
        rows = [{"full_date": "2026-07-30", "time": "23:08", "mood": "good", "activities": "Walk"}]
        payload = normalize_backup(self.root, rows)
        self.assertEqual(payload["csvMismatches"], {"mood": 0, "time": 0, "activities": 0})

    def test_csv_reconciliation_reports_changed_fields(self):
        rows = [{"full_date": "2026-07-30", "time": "22:08", "mood": "bad", "activities": "Other"}]
        payload = normalize_backup(self.root, rows)
        self.assertEqual(payload["csvMismatches"], {"mood": 1, "time": 1, "activities": 1})

    def test_unlinked_goal_uses_null_activity_id(self):
        self.root["goals"][0]["id_tag"] = -1
        payload = normalize_backup(self.root)
        self.assertIsNone(payload["goals"][0]["activitySourceId"])
        self.assertEqual(payload["goalStateSummary"][0]["rawState"], 0)
        self.assertEqual(payload["goalStateSummary"][0]["completionCount"], 1)


if __name__ == "__main__":
    unittest.main()
