# Concept Playgrounds

Small interactive apps that teach a technical concept by letting you play with it.

**[DataTown](index.html)** connects all five playgrounds. Follow QuickBite order QB-1042 through 12 experiments, investigate three incidents and manage the data team for a week. Change Priya’s receipt in the sandbox to use it in each full playground. Playground experiments use a copy so they don’t change the live order. Standalone sites keep their original examples.

The map and sandbox share a simulation. Click a parcel, stop Spark during the dinner rush or compare checkout and reported revenue at midnight. One tick advances 15 simulated minutes and moves up to one batch per stop. Lessons and the guided tour pause the simulation. Reload to start a fresh shift with the saved receipt, passport and challenge progress.

Serve the repository root with `python3 -m http.server 8000` or deploy the root as a static site. No build or external services are required. Run `node --test town/tests/*.test.mjs` with Node 22.18+ to check the simulations.

| Playground | What you learn |
| --- | --- |
| [ontology](ontology/) | What an ontology is: classes, properties, and how a reasoner infers new facts |
| [metric-court](metric-court/) | Why two dashboards show different numbers, and how a semantic layer stops it |
| [kafka](kafka/) | Kafka for data engineers: topics, partitions, consumer groups, and delivery guarantees, with Python labs on Confluent Kafka |
| [table-formats](table-formats/) | How Delta Lake, Apache Iceberg, and Apache Hudi store tables on disk and when to use each: a daily "name that commit" puzzle, a week-long lake tycoon game, and PySpark labs that write real tables |
| [lake-library](lake-library/) | What a data catalog does, told as a library: why a lake needs one, how a table lookup and an atomic commit work, and how Apache Polaris and Unity Catalog compare. Flip between the story and real names |

Each playground is a self-contained static site in its own folder, deployed to Vercel as its own project with that folder as the root directory.
