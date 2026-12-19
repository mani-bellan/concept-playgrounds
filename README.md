# Concept Playgrounds

Small interactive apps that teach a technical concept by letting you play with it.

**[DataTown](index.html)** connects all five playgrounds. Follow QuickBite order QB-1042 through 12 experiments, run the pipeline, investigate three incidents and manage the data team for a week. The five full playgrounds open inside the town with their own examples and progress. DataTown saves its passport, order preferences and challenges in this browser. Reload to restart the live pipeline with the selected order.

Serve the repository root with `python3 -m http.server 8000` or deploy the root as a static site. No build or external services are required. Run `node --test town/tests/*.test.mjs` with Node 22.18+ to check the simulations.

| Playground | What you learn |
| --- | --- |
| [ontology](ontology/) | What an ontology is: classes, properties, and how a reasoner infers new facts |
| [metric-court](metric-court/) | Why two dashboards show different numbers, and how a semantic layer stops it |
| [kafka](kafka/) | Kafka for data engineers: topics, partitions, consumer groups, and delivery guarantees, with Python labs on Confluent Kafka |
| [table-formats](table-formats/) | How Delta Lake, Apache Iceberg, and Apache Hudi store tables on disk and when to use each: a daily "name that commit" puzzle, a week-long lake tycoon game, and PySpark labs that write real tables |
| [lake-library](lake-library/) | What a data catalog does, told as a library: why a lake needs one, how a table lookup and an atomic commit work, and how Apache Polaris and Unity Catalog compare. Flip between the story and real names |

Each playground is a self-contained static site in its own folder, deployed to Vercel as its own project with that folder as the root directory.
