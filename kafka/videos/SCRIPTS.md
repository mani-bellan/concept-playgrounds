# Video scripts

One short video per chapter, 3 to 5 minutes each. Record after you've done the chapter's lab yourself: the videos work best as "watch me do it" rather than a lecture.

**Setup for every video:** screen recording at 1080p (OBS, Loom, or QuickTime), the Kafka Kitchen site in one window and a terminal plus editor in the other, Docker running. Big font in the terminal (18pt or more).

**Shape of every video:**
1. The problem, in one sentence, at QuickBite (15 s)
2. The idea, shown in the simulator or incident (1 to 1.5 min)
3. The same idea on real Kafka, in the lab (2 to 3 min)
4. One-line takeaway and what's next (15 s)

When a video is up, put its YouTube ID in the chapter's `video` field in `src/chapters.js`. The course page embeds it in place of the "Video coming soon" card.

---

## Chapter 1: Why Kafka (Lab 0)

- Open: "Three apps need every order. Without Kafka, the order service calls all three. What happens when one is down?"
- Home page warm-up: answer the question, then take Analytics down, place orders, bring it back. Point at the bookmark catching up.
- Say: a topic is a log; each reader keeps its own offset.
- Terminal: `docker compose up -d --wait`. Explain in one line: one Confluent broker, KRaft mode, on localhost:9092.
- Editor: fill in `lab0_setup.py`, run it, run `python check.py 0`, paste the code on the Labs page.
- Show `kafka-topics --describe --topic orders`: three partitions (teaser for chapter 3).
- Close: "Write once, read many times. Next: what's inside the log."

## Chapter 2: Topics, the log, and offsets (Lab 1)

- Open: "A bug mangled yesterday's warehouse load. Do we need the source team to resend data?"
- Incident 01: answer, then try resetting to 0 (duplicates), 8 (still broken), and 5 (fixed).
- Lab 1: run once with the TODOs half done to show the "offsets []" message, fix `auto.offset.reset`, then show the second read returning nothing: commits in action.
- Show `kafka-consumer-groups --describe --group warehouse-loader` and point at CURRENT-OFFSET, LOG-END-OFFSET, LAG.
- Close: "Reading never deletes. Replay is just moving an offset."

## Chapter 3: Partitions and keys (Lab 2)

- Open: "Support sees orders delivered before they were paid."
- Incident 02: walk through No key, Event type, Restaurant (hot partition), Order ID.
- Incident 03: flip between 3 and 4 partitions; most keys move.
- Lab 2: run the check without a key first to show the failure, then key by order ID. Read out "every key landed where the simulator predicted".
- Mention: the Java client uses murmur2; set `partitioner: murmur2_random` in Python if both write to one topic.
- Close: "Same key, same partition, same order, as long as the partition count stays put."

## Chapter 4: Consumer groups and lag (Lab 3)

- Open: "Dinner rush. Lag is climbing."
- Incident 04: step from 1 to 4 consumers; stop on 3 to show why equal total capacity isn't enough.
- Incident 05: scale to 8 pods, see 4 idle, then add partitions.
- Lab 3, live: three terminals running `python lab3_groups.py consume kitchen`, one running `produce`. Ctrl+C one consumer and watch "Now own partitions" change in the others. Then start `consume analytics` and see it read all 12.
- Close: "Same group shares, different groups each get everything, partitions cap parallelism."

## Chapter 5: Offsets and delivery guarantees (Lab 4)

- Open: "Customers charged twice after a deploy."
- Incident 07 quickly: why a new dashboard shows only new orders (`auto.offset.reset`).
- Incident 08: toggle commit before and after, then idempotent. Name the three guarantees.
- Lab 4: run the check after each TODO; the messages walk through lost, then duplicated, then fixed.
- Data engineering tie-in: MERGE or upsert keyed on order ID in the warehouse.
- Close: "Commit after the work, and make the work safe to repeat."
