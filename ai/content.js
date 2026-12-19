export function create(order) {
  const { id, customer, city, amount, status, item, restaurant } = order;
  return {
    name: "AI Workshop",
    title: "Can a chatbot prove what it says?",
    intro: `${customer} wants to check a receipt from ${restaurant}. Build a tiny search engine, then catch the bot making up a tip. No model or API key needed.`,
    chapters: [
      {
        title: "Embeddings: a map of meaning",
        lesson: "An embedding turns something like a sentence into a list of numbers called a vector. A model learns to put related phrases near each other. That lets a search for ‘how much’ find ‘original price’ even without matching words. We'll use four handmade switches instead of a trained model so you can see every calculation.",
        everyday: "Sort recipes by how sweet, sour and spicy they taste. Two dishes can have completely different names but land close together on your taste map.",
        example: `Our switches mean cost, status, place and food, in that order. ‘Original price: ₹${amount}’ lights up cost. ‘${item} in ${city}’ lights up place and food. Real embedding dimensions rarely have such tidy names.`,
        code: `# Same map for question and receipt\nhow_much = [1, 0, 0, 0]\nprice    = [1, 0, 0, 0]\nlocal_dish = [0, 0, 1, 1]`,
        source: ["Google: Embeddings", "https://developers.google.com/machine-learning/crash-course/embeddings"],
        quiz: [
          { q: "Which vector describes ‘price and status’?", options: ["[0, 1, 1, 0]", "[1, 1, 0, 0]", "[1, 0, 0, 1]"], answer: 1, why: "The first two switches stand for cost and status. Neither place nor food is mentioned." },
          { q: "₹250 and ₹750 both light up only cost. Where do we read the exact amount?", options: ["The vector length", "The first switch", "The original text"], answer: 2, why: "The vector helps us find a price. It deliberately throws away the number itself." },
        ],
      },
      {
        title: "Vector databases: keep the receipt",
        lesson: "Store a vector with an ID and metadata (labels like order number), plus the source text or a link to it. A vector database can find nearby vectors. Use exact filters for things you already know, such as which receipt to search. Separately enforce what the signed-in customer is allowed to read.",
        everyday: "A librarian can recommend similar books. But if you want a passage from your own notebook, first hand over the right notebook.",
        example: `${customer} has two receipts. Both price lines have identical vectors. Select ${id} before ranking so the other receipt can't take the only spot. For a known field on a known order, a direct database lookup is simpler still.`,
        code: `record = {\n    "key": "${id}:price", "order": "${id}",\n    "vector": [1, 0, 0, 0],\n    "text": "Original price: ₹${amount}"\n}`,
        source: ["Qdrant: Points, vectors and payloads", "https://qdrant.tech/documentation/concepts/points/"],
        quiz: [
          { q: "What belongs in an exact filter?", options: [id, "Similar to ‘expensive’", "Sounds like a complaint"], answer: 0, why: "An order number is an identifier. A near match is still the wrong receipt." },
          { q: "We replace the embedding model with a different one. Both return 384 numbers. What should we check?", options: ["Only the vector length", "That queries and stored vectors use compatible maps", "Whether both run at the same speed"], answer: 1, why: "Equal length doesn't mean the coordinates line up. Re-embed stored text when switching to an incompatible model." },
        ],
      },
      {
        title: "Similarity search: who comes first?",
        lesson: "Cosine similarity measures how closely two nonzero vectors point in the same direction. Multiply matching coordinates and add them (the dot product), then divide by the product of the two lengths. Higher scores rank first. A minimum score can reject weak matches; top k caps how many survive. Neither checks truth.",
        everyday: "Two arrows can point due east even if one is twice as long. Their cosine is 1. Turn one due north and it drops to 0.",
        example: `For ‘price and status’, a price line scores 1 ÷ √2 ≈ 0.71. ‘City: ${city}’ shares no switches and scores 0. A cutoff of 0.8 would lose the price! We scan every row; large indexes can trade some missed neighbors for faster search.`,
        code: `from math import hypot\nq, v = [1, 1, 0, 0], [1, 0, 0, 0]\ndot = sum(a*b for a, b in zip(q, v))\nprint(round(dot / (hypot(*q) * hypot(*v)), 2))`,
        source: ["scikit-learn: Cosine similarity", "https://scikit-learn.org/stable/modules/generated/sklearn.metrics.pairwise.cosine_similarity.html"],
        quiz: [
          { q: "What is the cosine of [1, 0] and [3, 0]?", options: ["3", "0", "1"], answer: 2, why: "The dot product is 3, but the lengths are 1 and 3. Dividing gives 1." },
          { q: "Scores are 0.94, 0.72 and 0.41. With k = 3 and a minimum of 0.75, how many get through?", options: ["One", "Two", "Three"], answer: 0, why: "Only 0.94 clears the minimum. Three is a ceiling, not a quota." },
        ],
      },
      {
        title: "Chunking: where to cut",
        lesson: "A chunk is a piece of a document we embed and retrieve as a unit. Too big and unrelated topics can hide a match. Too small and the answer gets separated from its label. Try natural boundaries like receipt lines. In prose, repeating a sentence across a boundary can preserve context but costs space and may return duplicates.",
        everyday: "Cut a recipe into cards. ‘Bake for 20 minutes’ is more useful beside the oven temperature than on a card by itself.",
        example: `A search for cost finds ‘Original price’ but can't quote a number if ‘₹${amount}’ sits on another scrap. Keep them together. If people often ask for price and status together, try one summary card with both.`,
        code: `receipt = "Original price: ₹${amount}\\nStatus: ${status}"\nlines = receipt.splitlines()  # two complete facts\nsummary = " | ".join(lines)    # one combined chunk`,
        source: ["Microsoft: Chunk documents for vector search", "https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-chunk-documents"],
        quiz: [
          { q: "Which cut keeps a price interpretable on its own?", options: ["Between label and value", "After the complete price line", "Between currency and digits"], answer: 1, why: "A complete field says both what the number means and what it is." },
          { q: "Two overlapping chunks repeat the same sentence. What can go wrong with top 2?", options: ["Both slots may say the same thing", "The cosine must exceed 1", "The original source changes"], answer: 0, why: "Two near-duplicates can crowd out another fact. Check for repetition before passing passages on." },
        ],
      },
      {
        title: "RAG: show the evidence",
        lesson: "Retrieval-augmented generation (RAG) looks up passages and gives them to a writer along with the question. A model can still hallucinate: produce a plausible claim it made up. Check each claim against the cited passage. When evidence runs out, say what's missing. Our writer uses simple rules so you can trace every answer.",
        everyday: "It's an open-book exam. A page number only helps if the page actually backs up what you wrote.",
        example: `‘Original price: ₹${amount}’ supports the original cost, not the amount finally charged. ‘Status: ${status}’ says nothing about a tip. Missing information is not evidence of ₹0.`,
        code: `context = {"price": ("₹${amount}", "A")}\nfor field in ["price", "tip"]:\n    if field in context:\n        value, source = context[field]\n        print(field, value, f"[{source}]")\n    else:\n        print(field, "unknown")`,
        source: ["Lewis et al.: Retrieval-Augmented Generation", "https://arxiv.org/abs/2005.11401"],
        quiz: [
          { q: "The right passage ranked first but the writer received only the question. What broke?", options: ["Embedding length", "The handoff of evidence", "The receipt's price"], answer: 1, why: "Retrieval is only half the job. The writer needs the retrieved passage in its input." },
          { q: "A bot cites the city line for a promised refund date. How should you grade that claim?", options: ["Verified because there's a citation", "Verified if the score is high", "Unsupported"], answer: 2, why: "A relevant receipt can still lack the specific fact. Ask for a refund record or leave the date unknown." },
        ],
      },
    ],
    incidents: [
      {
        title: "Breakfast prices at dinner",
        story: `${customer} asks about ${id}. The bot quotes ₹180 from yesterday's breakfast.`,
        evidence: ["Both price lines scored 1.00", "Search log: all my orders → take 1 → QB-1008"],
        q: "Which change reliably targets dinner?",
        options: ["Raise the minimum to 1", "Filter by order ID before ranking", "Prefer shorter text"], answer: 1,
        why: "Both receipts match the topic perfectly. A cutoff can't separate a tie.",
        fix: `Restrict the search to ${id} within the customer's authorized orders. Repeat the search with breakfast listed first.`,
      },
      {
        title: "The overnight model swap",
        story: "After a release, questions about cost find restaurants instead. Even a full scan gives the same bad ranking.",
        evidence: ["Stored vectors: model A, 384 dimensions", "Question vectors: incompatible model B, 384 dimensions", "Replaying with A restores the matches"],
        q: "What should the team do first?",
        options: ["Restore A for questions", "Increase k to 100", "Shorten every receipt"], answer: 0,
        why: "The index still speaks A's coordinate system. Scanning more rows won't translate B's vectors.",
        fix: "Keep serving A while rebuilding a separate index with B. Compare known questions and switch the index and query model together.",
      },
      {
        title: "A price without digits",
        story: "An export changed the receipt layout. The bot finds the right heading but answers ‘unknown’.",
        evidence: ["Chunk 6: Original price", `Chunk 7: ₹${amount}`, "Only chunk 6 reached the writer"],
        q: "What fixes the missing context at ingestion?",
        options: ["Require a higher score", "Rewrite the question in capitals", "Index each label with its value"], answer: 2,
        why: "The search found the label exactly. The export split off the only part the customer needed.",
        fix: "Parse fields before chunking. Rebuild the affected vectors and check that a top-one price search returns the amount too.",
      },
      {
        title: "The imaginary courier",
        story: "The assistant says ‘Ravi handled this order [B].’ Support can't verify the name.",
        evidence: [`[B] Status: ${status}`, `[C] City: ${city}`, "Writer input: B and C only"],
        q: "What's safe to send?",
        options: ["Ravi, citing both lines", "Courier unknown from this receipt", "Ravi if B ranked first"], answer: 1,
        why: "Neither line names a person. The answer invented a detail even though retrieval worked.",
        fix: "Check each name against an authorized assignment record. If none is available, withhold the name and test this missing-field case again.",
      },
    ],
    labs: [
      {
        title: "Build a four-switch encoder",
        task: "Run the encoder. Add ‘bill’ to the first set and try ‘bill and city’. Predict the two switches that turn on.",
        hint: "The & operator returns the words shared by two sets. A nonempty result turns into 1.",
        code: `topics = [{"cost", "price"}, {"status"}, {"city"}, {"dish"}]
def embed(text):
    words = set(text.lower().split())
    return [int(bool(words & topic)) for topic in topics]

for text in ["cost and status", "Original price", "bill and city"]:
    print(text, embed(text))`,
        expected: "cost and status [1, 1, 0, 0]\nOriginal price [1, 0, 0, 0]\nbill and city [0, 0, 1, 0]",
        check: { q: "After adding ‘bill’, what does ‘bill and city’ become?", options: ["[1, 0, 1, 0]", "[0, 0, 1, 0]", "[1, 1, 0, 0]"], answer: 0, why: "Bill now matches cost; city already matched place. This small dictionary only recognizes words we list." },
      },
      {
        title: "Rank the evidence",
        task: "Run a cosine search. Then raise the minimum to 0.8. How many of the two useful lines survive?",
        hint: "Compare the full score to the minimum before rounding for display.",
        code: `from math import hypot
query = [1, 1, 0, 0]
docs = {"city": [0, 0, 1, 0], "price": [1, 0, 0, 0], "status": [0, 1, 0, 0]}
minimum = 0.6
def cosine(name):
    v = docs[name]
    dot = sum(a*b for a, b in zip(query, v))
    return dot / (hypot(*query) * hypot(*v))

ranked = sorted(docs, key=cosine, reverse=True)
for name in ranked:
    if cosine(name) >= minimum:
        print(name, round(cosine(name), 2))`,
        expected: "price 0.71\nstatus 0.71",
        check: { q: "With the higher minimum, why is the output empty?", options: ["Ties cancel", "Sorting removed all rows", "Each line matches only one of two topics"], answer: 2, why: "Both scores are about 0.707. Try a summary vector [1, 1, 0, 0] to see a perfect match." },
      },
      {
        title: "Write only what you can cite",
        task: "Run the rule-based writer. Remove B from the selected sources without deleting the receipt. Check what the writer can still say.",
        hint: "The writer loops over its context, not every line in storage. Keep the field names unchanged.",
        code: `receipt = {"A": ("price", "₹${amount}"), "B": ("status", "${status}")}
selected = ["A", "B"]
context = {receipt[key][0]: (receipt[key][1], key) for key in selected}
for field in ["price", "status", "tip"]:
    if field in context:
        value, key = context[field]
        print(f"{field}: {value} [{key}]")
    else:
        print(f"{field}: unknown")`,
        expected: `price: ₹${amount} [A]\nstatus: ${status} [B]\ntip: unknown`,
        check: { q: "With only A selected, which fields are unknown?", options: ["Tip only", "Status and tip", "All three"], answer: 1, why: "The status still exists in storage, but it isn't visible to the writer. The tip isn't recorded at all." },
      },
    ],
    game: {
      title: "Receipt referee",
      rules: "You're the last check before a reply reaches the customer. Judge each draft using only the evidence on its ticket. Keep supported claims, correct contradictions and flag missing facts.",
      rounds: [
        { q: `[A] Original price: ₹${amount}. Draft: ‘Originally ₹${amount} [A].’`, options: ["Keep", "Change to ₹0", "Flag missing price"], answer: 0, why: "The claim matches the field and cites its source." },
        { q: `[B] City: ${city}. Draft: ‘It arrived in ${city} at 8 pm.’`, options: ["Keep both details", "Keep only the recorded city", "Keep only 8 pm"], answer: 1, why: "The city is recorded. Neither arrival nor time is established by a city line." },
        { q: `[C] ${id}: ${status}. [D] QB-1008: Pending. Draft: ‘${id} is Pending [D].’`, options: ["Keep", "Use both statuses", `Correct to ${status} [C]`], answer: 2, why: "D is real evidence for a different order." },
        { q: `[E] Dish: ${item}. Draft: ‘${customer} always orders ${item}.’`, options: ["Limit it to this order", "Keep ‘always’", "Change ‘always’ to ‘never’"], answer: 0, why: "One receipt says nothing about every other meal." },
        { q: "[F] Price match: cosine 0.91. Draft: ‘There is a 91% chance this price is correct.’", options: ["Keep", "Round to 90%", "Remove the probability"], answer: 2, why: "A cosine measures direction, not the probability of a true answer." },
        { q: "[G] Tip field blank. Draft: ‘No tip was paid [G].’", options: ["Keep", "Mark tip unknown", "Assume a standard 10%"], answer: 1, why: "A blank field doesn't distinguish a missing entry from a zero payment." },
      ],
    },
    simulator: receiptSearch(order),
  };
}

function receiptSearch({ id, customer, amount, status, city, item }) {
  const fields = ["Original price", "Status", "City", "Dish"];
  const receipts = [
    { order: "QB-1008", values: ["₹180", "Pending", "Pune", "Toast"] },
    { order: id, values: [`₹${amount}`, status, city, item] },
  ];
  return {
    title: "Run the receipt desk",
    goal: `For ${customer}'s ${id}, cite the original price and status, and leave the tip unknown. Keep other receipts out of the writer's input.`,
    controls: [
      ["Search for", "Price", "Price + status", "City"],
      ["Search within", "Both receipts", id],
      ["Chunk by", "Field", "Paired fields", "Whole receipt"],
      ["Minimum cosine", "0.80", "0.60"],
      ["Send to writer", "Top 1", "Top 2", "Nothing"],
      ["Missing facts", "Guess a tip", "Say unknown"],
    ],
    run([topic, scoped, size, threshold, depth, abstain]) {
      const query = [[1, 0, 0, 0], [1, 1, 0, 0], [0, 0, 1, 0]][topic];
      const width = [1, 2, 4][size];
      const minimum = [0.8, 0.6][threshold];
      const k = [1, 2, 0][depth];
      const ranked = [];
      for (const receipt of receipts) {
        if (scoped && receipt.order !== id) continue;
        for (let start = 0; start < fields.length; start += width) {
          const labels = fields.slice(start, start + width);
          const facts = Object.fromEntries(labels.map((label, i) => [label, receipt.values[start + i]]));
          const vector = fields.map(label => Number(labels.includes(label)));
          const dot = vector.reduce((sum, bit, i) => sum + bit * query[i], 0);
          const score = dot / (Math.hypot(...query) * Math.hypot(...vector));
          ranked.push({ order: receipt.order, key: `${receipt.order}:${start + 1}`, facts, vector, score });
        }
      }
      ranked.sort((a, b) => b.score - a.score);
      const context = ranked.filter(doc => doc.score >= minimum).slice(0, k);
      const requested = ["Original price", "Status", "Tip"];
      const sources = requested.map(label => context.find(doc => doc.order === id && label in doc.facts));
      const claims = requested.map((label, i) => {
        const source = sources[i];
        if (source) return `${label}: ${source.facts[label]} [${source.key}]`;
        return `${label}: ${label === "Tip" && !abstain ? "₹50 (invented)" : "unknown"}`;
      });
      const problem = !k ? "Search results never reach the writer. Send at least one match."
        : !context.length ? "Nothing cleared the minimum. Compare the best score to the cutoff."
        : context.some(doc => doc.order !== id) ? "Another receipt took a slot. Narrow the search before ranking."
        : !sources[0] ? "A city match doesn't answer either question. Change the search terms."
        : !sources[1] && topic === 0 ? "A price query misses the separate status line. Search for both topics."
        : !sources[1] ? "Status tied with price but missed the cut. Send both lines or pair them."
        : !abstain ? "No source lists a tip. Don't fill in the blank."
        : "";
      return {
        headers: ["Source", "Chunk", "Vector", "Writer", "Cosine"],
        rows: ranked.map((doc, i) => [doc.key, Object.entries(doc.facts).map(([label, value]) => `${label}: ${value}`).join(" · "), doc.vector.join(" "), i < context.length ? "Sent" : doc.score < minimum ? "Below minimum" : "Not sent", doc.score.toFixed(2)]),
        bars: ranked.map(doc => doc.score),
        stats: [["Query", query.join(" ")], ["Chunks", ranked.length], ["Sent", context.length]],
        steps: [
          ["Cut", `Keep ${width} field(s) together. Source keys give the order and first field number.`],
          ["Embed", `Switches mean cost, status, place and food. The query is [${query.join(", ")}].`],
          ["Filter", scoped ? `Only ${id} can compete.` : `Both of ${customer}'s receipts can compete. The older one comes first in ties.`],
          ["Rank", `Sort by cosine, keep scores ≥ ${minimum.toFixed(2)}, then take up to ${k}. Sent: ${context.map(doc => doc.key).join(", ") || "nothing"}.`],
          ["Write", `Quote only fields from ${id} in the sent chunks. ${abstain ? "Leave missing facts unknown." : "This writer invents a tip when it's missing."}`],
        ],
        ok: !problem,
        feedback: `${claims.join(" · ")}. ${problem || "Both claims have sources. A missing tip stays unknown."}`,
        code: `# Pseudocode: one switch per field, exact scan
query = [${query.join(", ")}]
chunks = split_fields(my_receipts, width=${width})
${scoped ? `chunks = [c for c in chunks if c.order == "${id}"]` : "# Both receipts are eligible"}
for c in chunks:
    v = embed_fields(c)
    c.score = dot(query, v) / (length(query) * length(v))
ranked = sorted(chunks, key=lambda c: c.score, reverse=True)
context = [c for c in ranked if c.score >= ${minimum}][:${k}]
for field in ["Original price", "Status", "Tip"]:
    fallback = ${abstain ? '"unknown"' : '"₹50" if field == "Tip" else "unknown"'}
    print(quote_or(context, "${id}", field, fallback))`,
      };
    },
  };
}
