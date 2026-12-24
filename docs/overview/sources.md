# Terms and Sources

Harness grew from daily work, and most of its ideas already have a name in research or engineering. This page links the two, so that a reader can look an idea up. The papers did not produce the design, and none of them measured Harness.

## Deciding whether something is needed

**First principles** means going back to what is known to be true and reasoning from there, instead of copying what exists. The idea goes back to [Aristotle](https://plato.stanford.edu/entries/aristotle/). Before a requirement is accepted, ask which real need it follows from.

**YAGNI** ("you aren't gonna need it") is the matching rule in software: do not build a feature before it is needed. [Fowler](https://martinfowler.com/bliki/Yagni.html) limits it to features built in advance. It is no excuse to skip work that keeps the code easy to change.

## The gap between a person and an agent

| Harness | Term | Source | What it says |
| --- | --- | --- | --- |
| Cognition gap | Common ground | [Clark & Brennan, 1991](https://web.stanford.edu/%7Eclark/1990s/Clark,%20H.H.%20_%20Brennan,%20S.E.%20_Grounding%20in%20communication_%201991.pdf) | People who communicate keep building shared knowledge and assumptions, and how they do it depends on the medium |
| What a person expects of an agent | Mental model | [Bansal et al., 2019](https://ojs.aaai.org/index.php/HCOMP/article/download/5285/5137/8386) | How well a person understands what the AI can do affects the result of the team, beyond the accuracy of the AI |

**Limit:** the first describes people talking to each other, the second used a game. Neither studied coding agents.

## Attention at the start and the end

Models use information at the start of a context (**primacy bias**) and at the end (**recency bias**) better than information in the middle.

| Source | Finding |
| --- | --- |
| [Liu et al., 2024](https://aclanthology.org/2024.tacl-1.9/), "Lost in the Middle" | Accuracy follows a U shape: best at both ends, worst in the middle |
| [Guo & Vosoughi, 2024](https://arxiv.org/abs/2406.15981) | Similar effects appear in several model families, and prompting reduces them only in part |
| [Veseli et al., 2025](https://arxiv.org/abs/2508.07479) | The effect is strongest while the input fills up to about half of the context window. Beyond that, primacy weakens and recency stays fairly stable |

**Limit:** these are retrieval and question tasks on models up to 2025. Newer models may behave differently.

## Learning from experience

| Harness | Term | Source | What it says |
| --- | --- | --- | --- |
| Lessons return at the next attempt | Verbal reinforcement | [Reflexion, 2023](https://arxiv.org/abs/2303.11366) | An agent that writes down what went wrong and reads it on the next try does better on the tasks tested |
| Good decisions are kept too | Experiential learning | [ExpeL, 2024](https://arxiv.org/abs/2308.10144) | Insights drawn from successes and failures help an agent on later tasks |
| `approach-reassess` | Double-loop learning | Argyris, 1977, summarized in this [encyclopedia entry](https://en.wikipedia.org/wiki/Double-loop_learning) | Question the goal or the rule itself, not only the last action |

## Shared work

| Harness | Term | Source | What it says |
| --- | --- | --- | --- |
| Work board | Blackboard architecture | [Hayes-Roth, 1985](https://dblp.dagstuhl.de/rec/journals/ai/Hayes-Roth85.html); [with language models, 2025](https://arxiv.org/abs/2507.01701) | Independent workers cooperate through one shared store |
| Completed phase | Definition of Done | [Scrum Guide](https://scrumguides.org/scrum-guide.html) | Work counts only when it meets an agreed description of its finished state |
| Cheap worker first, stronger one when needed | Model cascade | [FrugalGPT, 2023](https://arxiv.org/abs/2305.05176) | Trying cheaper models first can cut cost at similar quality, if answers can be judged |

## Evidence and review

| Harness | Term | Source | What it says |
| --- | --- | --- | --- |
| Evidence at a hand-over | Assurance case | [Rushby, 2015](https://www.csl.sri.com/~rushby/papers/sri-csl-15-1-assurance-cases.pdf) | A claim, the argument for it and the evidence belong together |
| A check outside the model | External feedback | [Huang et al., 2024](https://arxiv.org/abs/2310.01798) | Without outside feedback, models often fail to correct their own reasoning |
| Review by another model | Self-preference bias | [Panickssery et al., 2024](https://arxiv.org/abs/2404.13076) | Models tended to rate their own summaries higher than people did |

**Limit:** the last study covers summaries, not code. It supports using another model, and it does not show how much that helps in code review.

## Without a source

The monthly comparison of the author's own work has no published basis here. It cannot separate the effect of Harness from new models or different tasks; see [evaluation](../evaluation/README.md).
