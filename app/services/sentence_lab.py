"""Sentence Heatmap + Humanizer.

Colors every sentence by how AI-typical it *looks* (never a verdict) using the
same transparent cues as the AI detector — stock LLM phrases, connector openers,
passive constructions, flat rhythm, run-ons and generic openers — then offers a
*humanizer*: deterministic, honest rewrite suggestions.

Honesty contract:
  * A low score is not proof of human authorship; detectors are fallible.
  * Suggestions never invent achievements — personal specifics stay as
    [bracketed placeholders] for the writer to fill in truthfully.
  * The goal is text that is specific and yours, not text that games a meter.

Mirrored client-side by ENG.heatmap in demo/assets/engines.js; parity is
enforced by tests/engine_parity.py.
"""
import re
import statistics

from .resume_ai import AI_PHRASES, CONNECTORS, PASSIVE_RE, _sentences, _tokens

GENERIC_OPENERS = [
    "as a highly motivated", "as a passionate", "i am a highly",
    "as a dedicated", "as an experienced", "as a results-driven",
    "i am writing to express", "with a proven track record",
    "as a dynamic", "being a",
]

# pure-filler phrases we can safely DELETE outright (sentence starts capitalized)
FILLER_DROP = [
    "it is important to note that", "it is important to note", "it is worth noting that",
    "it is worth noting", "in today's fast-paced world", "in today's digital age",
    "in today's digital landscape", "in conclusion", "in essence,", "overall,",
    "furthermore,", "moreover,", "additionally,", "importantly,", "notably,",
    "in summary,", "as a result,", "consequently,", "subsequently,", "accordingly,",
    "interestingly,",
]

# safe mechanical substitutions (word → simpler word), lowercase matching
SWAP = [
    ("utilize", "use"), ("utilizes", "uses"), ("utilizing", "using"),
    ("utilisation", "use"), ("utilization", "use"),
    ("leverage", "use"), ("leverages", "uses"), ("leveraging", "using"),
    ("in order to", "to"), ("due to the fact that", "because"),
    ("a large number of", "many"), ("a plethora of", "many"),
    ("a wide array of", "many"), ("numerous", "many"),
    ("commence", "start"), ("demonstrate", "show"), ("demonstrates", "shows"),
    ("facilitate", "help"), ("endeavour", "try"), ("endeavor", "try"),
    ("comprehensive", "full"), ("substantial", "large"),
]

WORD_BOUND = r"(?<![a-z]){}(?![a-z])"


def _has_phrase(s_low, phrase):
    return re.search(WORD_BOUND.format(re.escape(phrase)), s_low) is not None


def _drop_filler(text):
    out = text
    for f in FILLER_DROP:
        out = re.sub(WORD_BOUND.format(re.escape(f)) + r",?\s*", "", out, flags=re.I)
    return out


def _swap_words(text):
    out = text
    for old, new in SWAP:
        def rep(m, new=new):
            return new.capitalize() if m.group(0)[0].isupper() else new
        out = re.sub(WORD_BOUND.format(re.escape(old)), rep, out, flags=re.I)
    return out


def _capitalize(t):
    t = t.strip()
    return t[:1].upper() + t[1:] if t else t


def score_sentence(sent, ctx):
    """Score one sentence 4..97 + explain which cues fired + what to do."""
    low = sent.lower()
    words = _tokens(sent)
    wl = len(words)
    cues, hits = [], 0

    stock = [p for p in AI_PHRASES if _has_phrase(low, p) and p not in FILLER_DROP]
    filler = [p for p in AI_PHRASES if _has_phrase(low, p) and p in FILLER_DROP]
    filler += [f for f in FILLER_DROP if _has_phrase(low, f) and f not in filler]
    if filler:
        cues.append({"kind": "filler", "cue": f"throat-clearing opener: “{filler[0]}”",
                     "fix": "delete it and open with the actual fact"})
        hits += 26
    if stock:
        cues.append({"kind": "stock", "cue": f"stock LLM phrase: “{stock[0]}”",
                     "fix": f"swap “{stock[0]}” for the plain word or a concrete detail"})
        hits += 24
        if len(stock) > 1:
            hits += 10
    conn = next((c for c in CONNECTORS if low.startswith(c + " ") or low.startswith(c + ",")), None)
    if conn:
        cues.append({"kind": "connector", "cue": f"formal connector opener “{conn}”",
                     "fix": "drop the connector or move the point earlier"})
        hits += 14
    passives = PASSIVE_RE.findall(low)
    if passives:
        cues.append({"kind": "passive", "cue": f"passive voice: “{passives[0]}”",
                     "fix": "flip to active — name who did it"})
        hits += 16
    if ctx["burstiness"] < 0.35 and wl >= 8 and abs(wl - ctx["mean_len"]) <= 3:
        cues.append({"kind": "rhythm", "cue": "same-length rhythm as its neighbors",
                     "fix": "vary it: merge two ideas or split one"})
        hits += 12
    if wl > 30:
        cues.append({"kind": "runon", "cue": f"{wl}-word run-on",
                     "fix": "split into two sentences at the natural break"})
        hits += 8
    gen = next((g for g in GENERIC_OPENERS if low.startswith(g)), None)
    if gen:
        cues.append({"kind": "generic", "cue": f"generic opener “{gen}”",
                     "fix": "lead with the role + one number instead"})
        hits += 18
    swap_hits = [old for old, _ in SWAP if _has_phrase(low, old)]
    if swap_hits:
        cues.append({"kind": "buzzword", "cue": f"jargon: “{swap_hits[0]}”",
                     "fix": f"“{_swap_words(swap_hits[0])}” reads more human"})
        hits += 6
    has_number = bool(re.search(r"\d", sent))
    has_I = bool(re.search(r"\b(I|my|we|our)\b", sent))
    if has_number and has_I:
        hits -= 14  # personal + specific reads human
    if wl <= 6:
        hits -= 6   # short punchy sentence
    score = max(4, min(97, 12 + hits))
    tone = "high" if score >= 55 else "mid" if score >= 30 else "low"
    return score, tone, cues


def _humanize_sentence(sent, entry):
    """Deterministic rewrite: drop filler, swap jargon, bracket-personalize."""
    out = sent
    why = []
    after_drop = _drop_filler(out)
    if after_drop != out:
        out = _capitalize(after_drop)
        why.append("deleted filler opener")
    after_swap = _swap_words(out)
    if after_swap != out:
        out = after_swap
        why.append("simplified jargon")
    kinds = {c["kind"] for c in entry["cues"]}
    if "passive" in kinds:
        why.append("passive flagged — rewrite actively, e.g. start with [who did it]")
    if "rhythm" in kinds or "runon" in kinds:
        if len(out) > 150:
            cut = out.rfind(" and ", 60, len(out) - 40)
            if cut > 0:
                out = out[:cut].rstrip(" .") + ". " + _capitalize(out[cut + 5:])
                why.append("split the run-on")
    if entry["score"] >= 55 and "filler" not in kinds and "stock" not in kinds \
            and "passive" not in kinds:
        why.append("add one specific only you know — [a number, a name, a date]")
    return out, why


def analyze_heatmap(text):
    """Full document heatmap + humanized rewrite of flagged sentences."""
    cleaned = (text or "").strip()
    sentences = _sentences(cleaned)
    if len(_tokens(cleaned)) < 40 or len(sentences) < 3:
        return {"ok": False,
                "error": "Paste more text (40+ words, a few sentences) for a sentence heatmap."}

    lens = [len(_tokens(s)) for s in sentences]
    mean_len = statistics.fmean(lens)
    std_len = statistics.pstdev(lens) if len(lens) > 1 else 0.0
    ctx = {"mean_len": mean_len, "burstiness": std_len / max(mean_len, 1)}

    scored, out_sents = [], []
    for s in sentences:
        score, tone, cues = score_sentence(s, ctx)
        entry = {"text": s, "score": score, "tone": tone, "cues": cues}
        out_sents.append(entry)
        scored.append(score)

    flagged = [e for e in out_sents if e["score"] >= 30]
    avg = round(sum(scored) / len(scored), 1)
    if avg >= 45:
        band, tone = "Reads strongly AI-typical — personalize the red lines first", "danger"
    elif avg >= 25:
        band, tone = "Mix of human and machine-flavored lines", "warn"
    else:
        band, tone = "Mostly natural rhythm and specifics", "good"

    changes, rewritten = [], []
    for e in out_sents:
        if e["score"] >= 30:
            new_s, why = _humanize_sentence(e["text"], e)
            if new_s != e["text"] or why:
                changes.append({"before": e["text"], "after": new_s, "why": why,
                                "applied": new_s != e["text"]})
            rewritten.append(new_s)
        else:
            rewritten.append(e["text"])

    return {
        "ok": True,
        "sentences": out_sents,
        "stats": {"sentences": len(out_sents),
                  "flagged": len(flagged),
                  "avg_ai_look": avg,
                  "clean_pct": round(100 * (len(out_sents) - len(flagged)) / len(out_sents))},
        "band": band, "tone": tone, "avg": avg,
        "changes": changes,
        "humanized_text": "\n".join(rewritten),
        "applied_count": sum(1 for c in changes if c["applied"]),
        "honesty_note": (
            "This humanizer deletes filler, swaps jargon and suggests active voice — it never "
            "invents facts: fill in [bracketed] specifics truthfully. A lower score afterwards "
            "means the text sounds more like YOU, not that any detector is 'beaten' — "
            "no tool can or should promise that."),
    }
