"""Consistency guards for the committed ablation study (no scores are asserted)."""
import json
from pathlib import Path

RES = Path(__file__).resolve().parents[2] / "docs/academic-report/results"


def load(name):
    return json.loads((RES / name).read_text(encoding="utf-8"))


def test_each_family_selects_exactly_the_validation_maximum():
    d = load("ablation-study.json")
    assert d["families"]
    for family, rows in d["families"].items():
        chosen = [r for r in rows if r["selected_on_validation"]]
        assert len(chosen) == 1, family
        assert chosen[0]["val"]["ndcg@10"] == max(r["val"]["ndcg@10"] for r in rows), family


def test_committed_hybrid_in_ablation_equals_the_original_evaluation():
    """The ablation re-scored the committed hybrid; it must reproduce evaluation-results.json (protocol unchanged)."""
    a = load("ablation-study.json")["finals"]["committed hybrid (evaluation-results.json)"]["test"]["ndcg@10"]
    e = load("evaluation-results.json")["test_results"]["Hybrid (tuned on validation)"]["NDCG@10"]["mean"]
    assert abs(a - e) < 1e-9


def test_confidence_intervals_bracket_means_and_baselines_present():
    d = load("ablation-study.json")["finals"]
    for name, v in d.items():
        lo, hi = v["test"]["ci95"]
        assert lo <= v["test"]["ndcg@10"] <= hi, name
    assert {"most popular (train)", "user-kNN CF (comparator)"} <= set(d)
