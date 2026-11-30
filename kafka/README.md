# Kafka Kitchen

A free, hands-on Kafka primer for data engineers. You join QuickBite, a food-delivery startup, and every order flows through Kafka. Learn the ideas in the browser, then run them on real Confluent Kafka in Python.

- **Home**: a live topic, a warm-up (one log, three apps, take one down and watch it catch up), and a jargon decoder.
- **Course**: five chapters, about 33 minutes plus labs: why Kafka; topics, the log, and offsets; partitions and keys; consumer groups and lag; offsets and delivery guarantees. Each has a lesson, everyday and data engineering examples, a video slot, incidents, a 2-question check, a lab, and sources.
- **Incidents**: eight problems data teams really hit. Make your call, then fix it in the simulator: replay after a bad deploy, out-of-order events, adding partitions, dinner-rush lag, idle pods, a copied `group.id`, an empty dashboard (`auto.offset.reset`), and double charges (commit timing and idempotency). "Show the Python" gives the confluent-kafka code for each fix.
- **Sandbox**: "Follow one message" steps one order through produce, the partitioner (`crc32(key) % partitions`, worked out on screen), the append and its offset, delivery to the owning consumer, and the commit, with a partition guess, any key you type, and the Python for each step. Below it, a live topic with partitions, a key strategy, a consumer group, lag, and rebalances.
- **Labs**: five Python labs against a Confluent Kafka broker in Docker, set up in one click with GitHub Codespaces or with one command (`setup.sh` for macOS and Linux, `setup.ps1` for Windows). `check.py` verifies each one and prints a code that unlocks it on the site. See [labs/README.md](labs/README.md).
- **Progress**: 49 points, ten badges, and a share card. Progress stays in the browser.

It's a static site with no build step and no dependencies:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Deploy to Vercel as its own project with `kafka/` as the root directory, like the other playgrounds. The labs run on the learner's machine, not on Vercel.

## Code

- `src/kafka.js`: the simulator. CRC-32 partitioner (librdkafka's default), range assignor, lag, `auto.offset.reset`, and the payments crash model
- `src/data.js`: warm-up, the eight incidents, glossary
- `src/chapters.js`: chapters, quizzes, sources, and each chapter's `video` (a YouTube ID, once recorded)
- `src/labs-data.js`: lab list and unlock codes
- `src/journey.js`: Follow one message
- `src/incidents.js` (one small simulator per incident), `src/sandbox.js`, `src/course.js`, `src/labs.js`, `src/progress.js`, `src/profile.js`, `src/app.js`, `src/ui.js`, `src/styles.css`
- `labs/`: Docker Compose file, setup scripts, lab exercises, worked solutions, and `check.py`
- `../.devcontainer/kafka-kitchen/`: the Codespaces setup
- `videos/SCRIPTS.md`: a recording plan for each chapter's video

## Content accuracy

- `node --test tests/` checks the simulator's rules (CRC-32 against zlib, range assignment, lag), that every incident starts broken and has exactly the fix its text describes, that chapters link every incident and lab, and that unlock codes match `labs/check.py`.
- `labs/check.py` lab 2 checks that a real broker puts every key where the simulator says (`crc32(key) % partitions`), and lab 3 checks the real range assignor's split. CI runs every lab solution against Confluent Kafka (`.github/workflows/kafka-kitchen.yml`).
- Defaults quoted in the course (`auto.offset.reset=latest`, auto-commit every 5 s, `consistent_random` partitioner, range assignor) come from librdkafka's CONFIGURATION.md, checked in November 2026 against confluent-kafka 2.16 and cp-kafka 8.4.
