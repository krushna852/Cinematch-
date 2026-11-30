# ML Ablation Study: why the hybrid trails popularity, and what changes

Source of every number: `results/ablation-study.json`, produced by `python -m evaluation.ablation_study` (runtime 1,915 s). The committed protocol, split, metrics and `evaluation-results.json` are unchanged. Dataset: MovieLens ml-latest-small, 579 users, per-user temporal split 70/10/20, positives = rating >= 4, full catalogue minus user history as candidates.

**Protocol.** One factor at a time around the committed hybrid. Each choice is the variant with the best **validation** NDCG@10 (history = train, target = validation). Test NDCG@10 (history = train + validation) is reported for every variant for transparency but was never used to choose. The winners were then combined into "tuned-v2" and scored once on test. The collaborative item-CF variant is an offline research system (it needs interaction data the product does not collect yet) and is **not shipped**.

## 1. Headline (test NDCG@10, 95% bootstrap CI over users)

| System | Val | Test | Test CI | Coverage@10 | ILD@10 |
|---|---|---|---|---|---|
| Committed hybrid | 0.0283 | 0.0334 | 0.0273 to 0.0399 | 0.106 | 0.454 |
| tuned-v2, content only | 0.0712 | 0.0835 | 0.0719 to 0.0964 | 0.021 | 0.926 |
| tuned-v2 + item-CF blend (offline) | 0.1026 | 0.1104 | 0.0975 to 0.1240 | 0.034 | 0.935 |
| Most popular (train) | 0.0616 | 0.0792 | 0.0677 to 0.0914 | 0.009 | 0.943 |
| User-kNN CF (comparator) | 0.0947 | 0.1088 | 0.0948 to 0.1221 | 0.025 | 0.944 |

**Reading it honestly.**

- tuned-v2 (content only) rises from 0.0334 to 0.0835, but its CI overlaps popularity's (0.0792). It is **statistically indistinguishable from the popularity baseline**, not better. It gets there mostly by weighting popularity heavily (below), and catalogue coverage falls from 0.106 to 0.021. So the accuracy gain is bought with much less personalisation and variety: a trade-off, and a regression on coverage.
- The CF blend reaches 0.1104, level with user-kNN (0.1088, overlapping CIs). Item-CF fills the gap that content features cannot, which supports hypothesis 2 in `ML Findings and Research Improvements.md` (collaborative signal matters on MovieLens). It does not beat the comparator.
- Differences smaller than the CI half-width (about 0.01) should not be read as real.

## 2. Factor sweeps (val / test NDCG@10; * = selected on validation)

**Feature representation (hybrid, committed weights).** Current genre x3 + tags x2 + title tokens 0.0283 / 0.0334; genre x1 0.0323 / 0.0410; genre x5 0.0270 / 0.0309; no tags 0.0398 / 0.0411; **genres only 0.0494 / 0.0529***; CountVectorizer (binary, L2) 0.0319 / 0.0355; SVD of TF-IDF with 64 / 128 / 256 dimensions 0.0481 / 0.0505, 0.0432 / 0.0459, 0.0426 / 0.0388. Findings: tag and title tokens hurt (they add noise and sparse tags are cold); TF-IDF vs Count is roughly equal in this hybrid (0.0334 vs 0.0355, within noise); compressing to 64 SVD dimensions loses little (0.0505 vs 0.0529) while larger dimensions do worse. Caveat: the tag file covers all users and times, a mild content-side leak that applies to every variant.

**Negative-feedback weight.** w_neg 0 / 0.1 / 0.25 / 0.5 / 1.0 gives val 0.0507* / 0.0500 / 0.0494 / 0.0454 / 0.0297 and test 0.0535 / 0.0544 / 0.0529 / 0.0494 / 0.0370. Small weights are harmless, large weights clearly hurt; the selected 0 and the committed 0.25 are within noise. Negative weight does raise coverage (0.103 to 0.136), so it still has a diversity role.

**Interest decay.** 16 combinations of per-event decay (1, 0.97, 0.9, 0.8) and time half-life (none, 24, 72, 168 h). Validation selects decay 0.9, no half-life (0.0506 / 0.0521*). On test the best was no decay at all (0.0609), the range across all 16 was 0.0509 to 0.0609, which is inside the noise band. MovieLens timestamps are batchy, so decay has little to act on; this does not show decay is useless for live click streams.

**Popularity blend.** w_pop 0.05 / 0.1 / 0.2 / 0.3 / 0.5 / 0.8 / 1.2 gives val 0.0318 / 0.0404 / 0.0494 / 0.0540 / 0.0638 / 0.0675 / **0.0676*** and test 0.0354 ... 0.0820. NDCG rises monotonically while coverage falls from 0.199 to 0.024. **The selected value is the edge of the grid**, so the true optimum is at least that large; at this weight the system is largely a popularity ranker with a content nudge.

**Candidate generation floor** (drop items with fewer than N train positives): no effect for N = 0 to 10 (identical scores), because the heavy popularity weight already pushes rare items out. Not useful in this configuration.

**Item-CF blend weight.** w_cf 0 / 0.25 / 0.5 / 1 / 2 / 4 gives val 0.0712 / 0.0785 / 0.0825 / 0.0911 / 0.1002 / **0.1026*** and test 0.0835 / 0.0918 / 0.0981 / 0.1053 / 0.1119 / 0.1104. Monotone gain, flattening near 2 to 4.

**MMR diversity.** On the CF system: none 0.1026 / 0.1104 (ILD 0.935); lambda 0.5 0.0974 / 0.1054 (0.963); 0.7 0.1028 / 0.1097 (0.950); **0.85 0.1041 / 0.1113* (0.941)**. MMR costs almost no accuracy at 0.7 to 0.85 and raises diversity, which supports keeping it.

## 3. Cold versus warm users (test NDCG@10, users split in thirds by positives in history)

| Segment | n | committed | tuned-v2 | tuned-v2 + CF | popular | user-kNN |
|---|---|---|---|---|---|---|
| low (<= 22) | 198 | 0.0306 | 0.0651 | 0.0806 | 0.0603 | 0.0873 |
| mid | 190 | 0.0288 | 0.0684 | 0.0966 | 0.0615 | 0.0874 |
| high (> 58) | 191 | 0.0406 | 0.1167 | 0.1535 | 0.1156 | 0.1512 |

tuned-v2 tracks popularity in every segment, so the content signal adds almost nothing even for heavy users; the CF blend helps most for mid and high users. Even the lowest segment still has at least 10 positive ratings (eligibility rule), so this is not a true zero-history cold start; the cold-start protocol in `evaluation-results.json` (first 1 / 3 / 5 events) remains the cold-start evidence.

## 4. Answer to "why does the hybrid underperform?"

1. Its content features were the weak part: genre-only features beat the committed mix by 58% (0.0334 to 0.0529), so the extra tokens were noise.
2. Popularity is the strongest single signal on this dataset, and the committed weight (0.2) is far below the validation optimum (>= 1.2).
3. Collaborative information is missing: adding an item-CF term moves the system to the level of user-kNN.
4. These gains trade away catalogue coverage; "better NDCG" here partly means "more popular items".

## 5. Decision and limits

- **Nothing was promoted.** The product ranker (`DEFAULT_CONFIG`, TypeScript) and `evaluation-results.json` are unchanged. A change needs: the new weights in both the Python reference and the TypeScript ranker, the numerical parity test, and a decision on the coverage trade-off (a product that shows mainly popular films may be a worse product despite a higher NDCG).
- The product has no collaborative data yet; the CF variant is research only.
- One-factor-at-a-time sweeps miss interactions; the popularity weight hit the grid edge; many comparisons share one test window; MovieLens ratings are a proxy for clicks; popularity priors use every user's training window.
- ml-32m was not run (not needed for this question; runtime and memory budget not spent).
