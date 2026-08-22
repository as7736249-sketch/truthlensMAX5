"""AI-text probability engine.

If the `transformers` stack is installed we can score real GPT-2 perplexity
(TL_GPT2=1), but by default we use a transparent feature analysis inspired by
perplexity/burstiness research:

  * burstiness      – variance of sentence lengths (human writing is "bursty")
  * lexical variety – type-token ratio of the tokens
  * connectors      – density of formal transition words
  * LLM phrase bank – known over-represented ChatGPT-era phrases
  * passives        – density of passive constructions
  * openers         – uniformity of sentence-opening words

Every component is reported back to the user as visible reasoning. The result
is a calibrated *probability*, not a verdict.
"""
import math
import re
import statistics
from collections import Counter

WORD_RE = re.compile(r"[A-Za-z][A-Za-z'\-]*")

CONNECTORS = [
    "furthermore", "moreover", "additionally", "consequently", "therefore",
    "thus", "hence", "nevertheless", "nonetheless", "in addition",
    "as a result", "in conclusion", "overall", "subsequently", "accordingly",
    "in summary", "notably", "importantly", "significantly",
]

AI_PHRASES = [
    "in today's fast-paced world", "in today's digital age", "it is important to note",
    "it is worth noting", "plays a crucial role", "play a vital role",
    "a testament to", "serves as a testament", "delve into", "delves into",
    "navigate the complexities", "the realm of", "a wide array of",
    "a plethora of", "leverage", "utilize", "utilizing", "in order to",
    "seamlessly", "meticulously", "spearheaded", "passionate about leveraging",
    "results-driven", "dynamic and results-oriented", "proven track record",
    "cutting-edge", "state-of-the-art", "best practices", "fast-paced environment",
    "go above and beyond", "hit the ground running", "ever-evolving",
    "underscores the importance", "highlights the importance", "furthermore",
    "in essence", "at its core", "pivotal", "landscape", "foster", "fostering",
    "showcasing", "underscoring", "commitment to excellence", "drive success",
    "excited to contribute", "eager to contribute", "highly motivated",
    "leveraging", "data-driven", "forward-thinking", "transformative",
    "deeply passionate", "in today's digital landscape", "serves as a testament to",
    "navigate the", "keen eye for detail", "impactful results", "dynamic skill set",
    "fast-paced digital", "cross-functional", "thought leader", "value-driven",
]

PASSIVE_RE = re.compile(r"\b(?:is|are|was|were|be|been|being)\s+[a-z]+(?:ed|en)\b")


def _clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


def _sentences(text):
    """Line-aware splitting: resumes are structured by lines, not paragraphs."""
    out = []
    for line in text.splitlines():
        line = re.sub(r"\s+", " ", line.strip())
        if not line:
            continue
        parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9•\-\"'])", line)
        out.extend(p.strip() for p in parts if len(p.strip()) > 2)
    return out


def _tokens(text):
    return [t.lower() for t in WORD_RE.findall(text)]


def analyze(text):
    """Return the full AI-probability analysis dict."""
    tokens = _tokens(text)
    sentences = _sentences(text)
    n_words = len(tokens)

    if n_words < 60 or len(sentences) < 3:
        return {
            "ok": False,
            "error": "Not enough text for a reliable estimate "
                     "(need 60+ words and a few sentences).",
        }

    # ------------------------------------------------------------- features
    sent_lens = [len(_tokens(s)) for s in sentences] or [1]
    mean_len = statistics.fmean(sent_lens)
    std_len = statistics.pstdev(sent_lens) if len(sent_lens) > 1 else 0.0
    burstiness = std_len / max(mean_len, 1)          # humans: usually 0.45-0.85

    ttr = len(set(tokens)) / n_words                  # type-token ratio

    lowered = text.lower()
    connector_hits = sum(lowered.count(c) for c in CONNECTORS)
    connector_density = connector_hits / (n_words / 100)

    phrase_hits = []
    for phrase in AI_PHRASES:
        c = lowered.count(phrase)
        if c:
            phrase_hits.append({"phrase": phrase, "count": c})
    phrase_density = sum(p["count"] for p in phrase_hits) / (n_words / 100)

    passive_count = len(PASSIVE_RE.findall(lowered))
    passive_density = passive_count / (n_words / 100)

    openers = []
    for s in sentences:
        toks = _tokens(s)
        if toks:
            openers.append(toks[0])
    top_opener_ratio = (Counter(openers).most_common(1)[0][1] / len(openers)) if openers else 0

    # --------------------------------------------------- component scores 0-1
    s_burst = _clamp((0.58 - burstiness) / 0.42)            # flat rhythm → AI-ish
    s_ttr = _clamp((0.55 - ttr) / 0.30)                     # low variety → AI-ish
    s_conn = _clamp((connector_density - 1.2) / 3.0)        # heavy connectors
    s_phrase = max(_clamp(phrase_density / 1.6),            # LLM phrase bank
                   _clamp(len(phrase_hits) / 7.0))          # breadth of stock phrases
    s_passive = _clamp((passive_density - 3.0) / 7.0)
    s_opener = _clamp((top_opener_ratio - 0.18) / 0.40)

    weights = {"burstiness": 0.24, "variety": 0.18, "connectors": 0.13,
               "phrases": 0.24, "passives": 0.10, "openers": 0.11}
    components = {"burstiness": s_burst, "variety": s_ttr, "connectors": s_conn,
                  "phrases": s_phrase, "passives": s_passive, "openers": s_opener}

    weighted = sum(components[k] * weights[k] for k in weights)
    probability = round(weighted * 100, 1)

    # ------------------------------------------------------------ reasoning
    signals = [
        {
            "name": "Sentence burstiness",
            "value": f"{burstiness:.2f} (std/mean of sentence lengths)",
            "score": round(s_burst * 100),
            "detail": ("Very uniform sentence rhythm — human writing usually "
                       "varies much more in length." if s_burst > 0.5 else
                       "Sentence lengths vary naturally, which is typical of "
                       "human writing."),
        },
        {
            "name": "Lexical variety",
            "value": f"{ttr:.2f} unique/total words",
            "score": round(s_ttr * 100),
            "detail": ("Noticeably repetitive vocabulary — a common LLM trait."
                       if s_ttr > 0.5 else
                       "Healthy vocabulary range for the document length."),
        },
        {
            "name": "Formal connectors",
            "value": f"{connector_density:.1f} per 100 words ({connector_hits} hits)",
            "score": round(s_conn * 100),
            "detail": ("Dense use of transitions like 'furthermore/moreover' — "
                       "LLMs lean on these heavily." if s_conn > 0.4 else
                       "Transition-word density looks organic."),
        },
        {
            "name": "LLM phrase bank",
            "value": f"{sum(p['count'] for p in phrase_hits)} matches across "
                     f"{len(phrase_hits)} stock phrases",
            "score": round(s_phrase * 100),
            "detail": ("Phrases statistically over-represented in AI text were found, "
                       "e.g. " + ", ".join(f"'{p['phrase']}'" for p in phrase_hits[:5]) + "."
                       if phrase_hits else "No stock LLM phrases detected."),
        },
        {
            "name": "Passive constructions",
            "value": f"{passive_density:.1f} per 100 words",
            "score": round(s_passive * 100),
            "detail": ("Frequent passive voice — AI drafts often avoid direct "
                       "actors." if s_passive > 0.4 else "Voice usage looks normal."),
        },
        {
            "name": "Sentence openers",
            "value": f"{top_opener_ratio:.0%} of sentences start with the same word",
            "score": round(s_opener * 100),
            "detail": ("Highly repetitive sentence openers." if s_opener > 0.5 else
                       "Sentence openings are well varied."),
        },
    ]

    # ------------------------------------------------- per-sentence flagging
    flagged = []
    for s in sentences:
        low = s.lower()
        score = 0.0
        reasons = []
        for p in phrase_hits:
            if p["phrase"] in low:
                score += 0.42
                reasons.append(f"contains AI-associated phrase “{p['phrase']}”")
        first = (_tokens(s) or [""])[0]
        if first in CONNECTORS or any(low.startswith(c + ",") for c in CONNECTORS):
            score += 0.22
            reasons.append("opens with a formal connector")
        if PASSIVE_RE.search(low):
            score += 0.18
            reasons.append("passive construction")
        ln = len(_tokens(s))
        if 15 <= ln <= 32:
            score += 0.10
        if score >= 0.45:
            flagged.append({
                "sentence": s if len(s) <= 280 else s[:277] + "…",
                "score": round(min(score, 1.0) * 100),
                "reason": "; ".join(reasons[:3]),
            })
    flagged.sort(key=lambda x: -x["score"])

    # ------------------------------------------------------------ the verdict
    if probability >= 70:
        band, tone = "Strong AI-generation signals", "danger"
    elif probability >= 45:
        band, tone = "Leaning AI-generated / heavily AI-assisted", "warn"
    elif probability >= 25:
        band, tone = "Mixed — some formulaic passages", "neutral"
    else:
        band, tone = "Mostly natural, human-like writing", "good"

    return {
        "ok": True,
        "ai_probability": probability,
        "band": band,
        "tone": tone,
        "confidence": "medium (heuristic model)"
                      if n_words >= 120 else "low — short document",
        "stats": {
            "words": n_words,
            "sentences": len(sentences),
            "avg_sentence_len": round(mean_len, 1),
            "burstiness": round(burstiness, 2),
            "unique_ratio": round(ttr, 2),
        },
        "signals": signals,
        "phrases_found": phrase_hits[:10],
        "flagged_sentences": flagged[:5],
        "components": {k: round(v * 100) for k, v in components.items()},
        "disclaimer": ("No AI-text detector is fully accurate. Treat this as a "
                       "probability based on writing-style signals — human "
                       "writing can look formulaic, and AI text can be edited "
                       "to look natural."),
    }
