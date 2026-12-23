# Predictor: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## Teachers and the runtime layer

A larger model labelled examples and served as a reference. The runtime became a small layer that can be retrained on a laptop or in a hosted notebook.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#255](https://github.com/dyphn1/Harness-everything/issues/255) | research(system-one): Laya as teacher/reference to train the deployable CUA-S1 scorer for #233 | 2026-11-27 |
| [#563](https://github.com/dyphn1/Harness-everything/issues/563) | System One: train stage on Google Colab (device flag + local launcher) | 2026-11-29 |
| [#567](https://github.com/dyphn1/Harness-everything/issues/567) | feat(system-one): ship the ECHL H external layer as the runtime | 2026-12-01 |
| [#571](https://github.com/dyphn1/Harness-everything/issues/571) | system-one: label fit vs oof vs holdout nll and run the layer fitter under the rss guard (follow-up of #569) | 2026-12-01 |
| [#572](https://github.com/dyphn1/Harness-everything/issues/572) | system-one: bind evaluation resume evidence for all-keep-base candidates (follow-up of #569) | 2026-12-01 |

## Data that lasts

Labels were captured on more hosts, history survived from month to month, and a recorded version could no longer be compared with itself.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#284](https://github.com/dyphn1/Harness-everything/issues/284) | test(system-one): mechanism-system-one-resident fails locally on Windows (EPERM cleanup, 0xC0000409 crash) | 2026-10-08 |
| [#304](https://github.com/dyphn1/Harness-everything/issues/304) | fix(codex): capture System One turn labels in the local observations store | 2026-10-13 |
| [#409](https://github.com/dyphn1/Harness-everything/issues/409) | discussion(system-one): long-term local decision manifold & weight-space evolution | 2026-12-02 |
| [#443](https://github.com/dyphn1/Harness-everything/issues/443) | fix(system-one): follow-ups from the #442 review (version-id grammar, systemOne output shape, evaluation resume) | 2026-12-04 |
| [#446](https://github.com/dyphn1/Harness-everything/issues/446) | System One cycle: keep cross-month history so trend promotion/rollback works | 2026-11-18 |
| [#447](https://github.com/dyphn1/Harness-everything/issues/447) | System One: manifest allows nested artifact paths that live runtime rejects | 2026-11-20 |
| [#458](https://github.com/dyphn1/Harness-everything/issues/458) | fix(system-one): re-evaluating a recorded version in a new cycle dir compares it against itself | 2026-11-20 |
| [#459](https://github.com/dyphn1/Harness-everything/issues/459) | fix(system-one): shared cycle history append has no single-writer guarantee | 2026-12-04 |
| [#500](https://github.com/dyphn1/Harness-everything/issues/500) | fix(labels): router shows workflow deferred but the label schema rejects it | 2026-11-26 |
