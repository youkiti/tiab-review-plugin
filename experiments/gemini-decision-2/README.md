<!-- Gemini gemini-decision-2 の評価結果と採否の記録。 -->
# Gemini gemini-decision-2 評価（2026-12-16）

**結論: `gemini-decision-2` はアプリに採用しない**（2026-12-16 オーナーの決定）。`gemini-decision-1` を使い続ける。

## 条件

- [gemini-decision-1 の評価](../gemini-decision-1/plan.md)と同じランナー・プロンプト・データ・指標で、モデル名だけを `gemini-decision-2` に替えた。
  設定は [config.json](config.json)（`model` 以外は Decision 1 の設定と同一）。
- 単価は Decision 1 と同じ入力 $0.10/100万トークン・出力なし。
- depression 1,993件と CQ1〜5 の16,645件を全件実行し、失敗0件。応答にモデル版の欄は無い。
- 機械集計は [report.md](report.md)、元の成功レジャは [results/](results/)。

再実行するときは、この `config.json` を `experiments/gemini-decision-1/config.json` に置き換えて、同じ手順で流す。
レジャとレポートは `experiments/gemini-decision-1/` に出るので、ここへ移す。

## Decision 1 との比較

同じ閾値で比べた。Decision 1 の値は [gemini-decision-1 のレジャ](../gemini-decision-1/results/)から同じ式で計算した。

depression（N=1,993、陽性280件）:

| 閾値 | モデル | Recall | Specificity | Precision | 見落とし | 誤って残す |
|---:|---|---:|---:|---:|---:|---:|
| 0.15（アプリの初期値） | decision-1 | 96.1% | 81.7% | 46.1% | 11 | 314 |
| 0.15 | decision-2 | 95.4% | 83.3% | 48.3% | 13 | 286 |
| 0.3 | decision-1 | 92.5% | 88.6% | 56.9% | 21 | 196 |
| 0.3 | decision-2 | 94.3% | 88.4% | 57.1% | 16 | 198 |
| 0.5 | decision-1 | 90.7% | 92.8% | 67.4% | 26 | 123 |
| 0.5 | decision-2 | 90.7% | 91.9% | 64.8% | 26 | 138 |

ROC AUC は decision-2 が 0.963（decision-1 は 0.958）。閾値0.3の見落とし16件のうち15件は decision-1 も見落とした。

CQ1〜5 合算（N=16,645、陽性259件、混同行列のマイクロ平均）:

| 閾値 | モデル | Recall | Specificity | Precision | 見落とし | 誤って残す |
|---:|---|---:|---:|---:|---:|---:|
| 0.15 | decision-1 | 99.2% | 56.3% | 3.5% | 2 | 7,153 |
| 0.15 | decision-2 | 98.8% | 65.9% | 4.4% | 3 | 5,581 |
| 0.3 | decision-1 | 96.9% | 68.8% | 4.7% | 8 | 5,116 |
| 0.3 | decision-2 | 96.1% | 74.0% | 5.5% | 10 | 4,257 |

合算の ROC AUC は decision-2 が 0.940（decision-1 は 0.928）。

データセット別の見落とし（閾値0.15 / 0.3）:

| データセット | 陽性 | decision-1 | decision-2 | decision-2 の ROC AUC |
|---|---:|---:|---:|---:|
| cq1 | 113 | 1 / 5 | 2 / 9 | 0.855（decision-1 0.840） |
| cq2 | 17 | 0 / 0 | 0 / 0 | 0.986（0.969） |
| cq3 | 16 | 0 / 1 | 0 / 0 | 0.884（0.887） |
| cq4 | 72 | 0 / 1 | 0 / 0 | 0.982（0.969） |
| cq5 | 41 | 1 / 1 | 1 / 1 | 0.990（0.989） |

所見:

- decision-2 は除外寄りで、同じ閾値で誤って残す件数が減る（閾値0.15で depression −28件、CQ1〜5 −1,572件）。
- その代わり、アプリの初期値0.15での見落としが増える（depression +2件、CQ1〜5 +1件）。閾値0.3で見ると、depression は5件減り、cq1 は4件増えた。
- 規則（閾値0.3の Recall）での判定は depression がフォールバック枠（94.3%）、CQ1〜5 合算が採用候補（96.1%）、cq1 単独は不採用（92.0%）。
- 入力は1件平均 depression 451トークン、応答時間の中央値は260ms。depression の費用は $0.090、depression と CQ1〜5 の計18,638件で $1.25。
