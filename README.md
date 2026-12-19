# Concept Playgrounds

Small interactive apps that teach a technical concept by letting you play with it.

**[DataTown](index.html)** connects all 12 playgrounds. Follow QuickBite order QB-1042 through 12 experiments, investigate three incidents and manage the data team for a week. Change Priya’s receipt in the sandbox to use it in each full playground. Playground experiments use a copy so they don’t change the live order. Standalone sites keep their original examples.

The map and sandbox share a simulation. Click a parcel, stop Spark during the dinner rush or compare checkout and reported revenue at midnight. One tick advances 15 simulated minutes and moves up to one batch per stop. Lessons and the guided tour pause the simulation. Reload to start a fresh shift with the saved receipt, passport and challenge progress.

Serve the repository root with `python3 -m http.server 8000` or deploy the root as a static site. No build or external services are required. Run `node --test town/tests/*.test.mjs` with Node 22.18+ to check the simulations.

| Playground | What you learn |
| --- | --- |
| [Transaction Town](transactions/) | Test a lost update at two cash registers. Compare locks, version checks, retries and rollback. |
| [Change Camera](cdc/) | Rebuild a live display from a snapshot and a change log without losing updates or reviving deleted tickets. |
| [Spark Factory](spark/) | Route a dinner rush through a simulated Spark job. See how filtering, skew, partitions and workers change finish time. |
| [Warehouse Architect](modeling/) | Join receipts to changing customer profiles. Compare star and snowflake schemas, reporting grain and history. |
| [Pipeline Control Tower](orchestration/) | Schedule an hourly report, wait for dependencies, retry a late load and backfill missing data. |
| [Data Detective](quality/) | Trace bad numbers through a pipeline, quarantine bad rows and decide when to page the team. |
| [AI Workshop](ai/) | Use small hand-built vectors to rank receipt snippets and answer only from retrieved evidence. |
| [ontology](ontology/) | What an ontology is: classes, properties, and how a reasoner infers new facts |
| [metric-court](metric-court/) | Why two dashboards show different numbers, and how a semantic layer stops it |
| [kafka](kafka/) | Kafka for data engineers: topics, partitions, consumer groups, and delivery guarantees, with Python labs on Confluent Kafka |
| [table-formats](table-formats/) | How Delta Lake, Apache Iceberg, and Apache Hudi store tables on disk and when to use each: a daily "name that commit" puzzle, a week-long lake tycoon game, and PySpark labs that write real tables |
| [lake-library](lake-library/) | What a data catalog does, told as a library: why a lake needs one, how a table lookup and an atomic commit work, and how Apache Polaris and Unity Catalog compare. Flip between the story and real names |

Each playground is a self-contained static site. Deploy its folder independently or deploy the repository root for all of DataTown. The seven sites listed first share a [workshop interface](workshop/contract.md). Edit the site's `content.js` for its lessons and simulation. After editing the shared interface, run `node workshop/build.mjs` and commit the generated entry pages so folder-only deployments work without a build step.

Run `node --test */tests/*.test.mjs` with Node 22.18+ and Python 3 to check the full collection. The seven new sites each include three downloadable, standard-library Python labs. Their browser simulations need no accounts, API keys, clusters or database servers.
