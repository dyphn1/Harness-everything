# Error Ledger Oracle #484 labelled pilot baseline

## Scope and provenance

This is the owner-approved, seeded 30-candidate pilot for issue #484. The repository scan was run at revision `d0fba682ad062ca294e10a3d1c6b6392e39f52ce` with ledger and memory hidden. Scan options: `--root . --hide-ledger --no-memory --home <external-temp-home> --json`. An attempted `--out` inside the target repository was rejected by the scanner, so scan output was directed to an external temporary directory. The published `candidates.json` is the exact scan report byte stream; SHA-256: `b70289fa09c00402b7ce211a18f2e338fba078ac545d75ced98f8142e527a6c0`.

The sample uses seed `484`, proportional largest-remainder allocation per link group (15 path-linked and 15 unmatched), then deterministic SHA-256 ranking of `seed:stratum:candidateId` within each stratum.

| Stratum | Population | Sampled |
| --- | ---: | ---: |
| path-linked × git | 33 | 13 |
| path-linked × doc | 4 | 2 |
| unmatched × git | 357 | 12 |
| unmatched × doc | 97 | 3 |
| **Total** | **491** | **30** |

## Row labels and adjudication

`rows.json` includes each sampled candidate's stratum, summary, path-linked records, source commit SHAs, draft and final outcomes, adjudication, and reason. The six mixed-class hub-file candidates use Option A: they count as false positives for specific, classifiable-error identification while retaining their original uncertainty reasons. Q7 (`58867ac2fb868297d2ee`) and Q8 (`6f7c48d023be8ad0c2a1`) remain marked provisional in their adjudication fields and count as false positives under the approved dispositions. Their source commit SHAs are listed per row.

A false positive here means the scan did not identify a specific, classifiable error. It does not mean the file contains no useful lesson; a mixed-class file can remain a discovery lead. The uncertainty reasons remain recorded so a later reviewer can see why the row was ambiguous.

## Metrics

Metrics were recomputed by the oracle using the final labels:

| Measure | Result | Denominator |
| --- | ---: | --- |
| Label coverage | 30 / 491 (6.1%) | all scan candidates |
| True positive, existing | 4 | decided sampled candidates |
| True positive, new | 3 | decided sampled candidates |
| False positive | 23 | decided sampled candidates |
| Uncertain / unlabelled | 0 / 461 | sample / full scan |
| Precision | 7 / 30 = 23.3% | decided sampled candidates |
| False-positive share among decided candidates | 23 / 30 = 76.7% | decided sampled candidates |
| Audited path pairs | 18 (2 true, 16 false) | decided path-linked candidate-record pairs |
| False-link share | 16 / 18 = 88.9% | audited path pairs |

The precision matches the owner-approved expected `7/30` (23.3%). This is a **pilot sample, not a population estimate**; the stratified sample is not weighted to estimate population precision.

## Reproduce

Run from the repository root with Node.js 24 and the repository dependencies installed. The commands below use a generated temporary directory and keep scratch artifacts outside the repository.

```sh
TMP=$(mktemp -d)
mkdir -p "$TMP/home" "$TMP/scan" "$TMP/ledger"
node error-ledger-bootstrap/scripts/scan.js --root . --hide-ledger --no-memory --home "$TMP/home" --out "$TMP/scan" --json
cp "$TMP/scan/candidates.json" "$TMP/candidates.json"
git archive d0fba682ad062ca294e10a3d1c6b6392e39f52ce .agents/harness-everything/errors | tar -x -C "$TMP/ledger"
node scripts/error-ledger-oracle.js --report "$TMP/candidates.json" --ledger "$TMP/ledger/.agents/harness-everything/errors" --json --out "$TMP/oracle-nolabels.json"
cp benchmarks/results/error-ledger-oracle-484-pilot/select.js "$TMP/select.js"
(cd "$TMP" && node select.js)
node scripts/error-ledger-oracle.js --report benchmarks/results/error-ledger-oracle-484-pilot/candidates.json --ledger "$TMP/ledger/.agents/harness-everything/errors" --labels benchmarks/results/error-ledger-oracle-484-pilot/labels.json --json --out "$TMP/oracle.json"
shasum -a 256 benchmarks/results/error-ledger-oracle-484-pilot/candidates.json
```

`sample.json` records the published report digest and stratum allocation. `oracle.json` is the full output of the final labelled oracle run. `select.js` uses the adjacent `candidates.json` and an `oracle-nolabels.json` generated in its working directory.
