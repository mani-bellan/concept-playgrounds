# Kafka Kitchen labs

Five short labs that run against a real Confluent Kafka broker on your machine, in Python. Each matches a chapter of the [Kafka Kitchen](../) course.

| Lab | File | You'll learn |
| --- | --- | --- |
| 0 | `lab0_setup.py` | Connect from Python and create a topic |
| 1 | `lab1_log.py` | Produce, consume with a group, commit, replay from an offset |
| 2 | `lab2_keys.py` | Message keys, partitions, and per-key ordering |
| 3 | `lab3_groups.py` | Consumer groups, partition assignment, rebalancing |
| 4 | `lab4_payments.py` | Manual commits and idempotent processing through a crash |

## Setup (once)

Pick one:

- **One click, nothing to install:** [Open in GitHub Codespaces](https://codespaces.new/mani-bellan/concept-playgrounds?quickstart=1&devcontainer_path=.devcontainer%2Fkafka-kitchen%2Fdevcontainer.json). VS Code opens in your browser with Kafka running and the Python client installed, in this folder. Needs a free GitHub account.
- **One command on your laptop:** install [Docker Desktop](https://docs.docker.com/get-started/get-docker/) and Python 3.9 or newer, then run this in an empty folder. It downloads the labs, starts Kafka, installs the client in `.venv`, and checks Python can reach Kafka. Safe to run again.

  ```sh
  # macOS, Linux, or Windows inside WSL
  curl -fsSL https://raw.githubusercontent.com/mani-bellan/concept-playgrounds/main/kafka/labs/setup.sh | bash
  ```

  ```powershell
  # Windows PowerShell
  irm https://raw.githubusercontent.com/mani-bellan/concept-playgrounds/main/kafka/labs/setup.ps1 | iex
  ```

- **By hand:**

  ```sh
  npx degit mani-bellan/concept-playgrounds/kafka/labs kafka-labs   # or download the repo
  cd kafka-labs
  docker compose up -d --wait          # one Confluent Kafka broker (KRaft, no ZooKeeper) on localhost:9092
  python3 -m venv .venv
  source .venv/bin/activate            # Windows: .venv\Scripts\activate
  pip install -r requirements.txt
  ```

## Each lab

1. Open the lab file and fill in the `TODO`s. Each has a hint.
2. Run `python check.py <lab number>`. It runs your code against the broker and explains anything that's wrong.
3. When it passes, it prints an unlock code. Paste it on the Labs page for points and badges.

Stuck? `solutions/` has a worked answer for each lab, and `python check.py <n> --solution` checks it.

## Handy commands

```sh
# List topics, describe one
docker compose exec broker kafka-topics --bootstrap-server broker:29092 --list
docker compose exec broker kafka-topics --bootstrap-server broker:29092 --describe --topic orders

# Watch messages with their keys and partitions
docker compose exec broker kafka-console-consumer --bootstrap-server broker:29092 \
  --topic lab2-order-events --from-beginning --property print.key=true --property print.partition=true

# See a group's members, offsets, and lag
docker compose exec broker kafka-consumer-groups --bootstrap-server broker:29092 --describe --group kitchen
```

When you're done: `docker compose down`. That removes the broker and all its topics; `docker compose up -d --wait` starts a fresh one.

## For maintainers

`kitchen.py` holds shared helpers. `check.py` holds every check and the unlock codes, which must match `../src/labs-data.js` (the web tests check this). `setup.sh` and `setup.ps1` are the one-command setups, and `.devcontainer/kafka-kitchen/` at the repo root is the Codespaces setup (it runs `setup.sh --system`). CI sets up with each of the three and runs the lab solutions against a real broker; see `.github/workflows/kafka-kitchen.yml`.
