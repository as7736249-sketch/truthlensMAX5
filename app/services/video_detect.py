"""AI Video Detector (stretch module).

Extracts frames with OpenCV and looks for statistical traces common in
generated/deepfake video:

  * face-region consistency  – faces flickering in/out or drifting in size
  * sharpness uniformity     – AI frames cluster abnormally tightly in
                                Laplacian variance (too-smooth or too-even detail)
  * temporal jumps           – background/identity discontinuities between
                                consecutive sampled frames

Runs asynchronously in a worker thread (Celery can be dropped in front when a
broker is configured — the task registry interface stays the same).
Frames are deleted after analysis. Results are probabilities + explanations.
"""
import os
import threading
import time
import uuid

TASKS = {}
_LOCK = threading.Lock()


def start_task(path, original_name, media="video"):
    task_id = uuid.uuid4().hex[:16]
    with _LOCK:
        TASKS[task_id] = {"status": "queued", "progress": 0.0, "media": media,
                          "result": None, "error": None, "filename": original_name,
                          "created": time.time()}
    threading.Thread(target=_run, args=(task_id, path, media), daemon=True).start()
    _gc()
    return task_id


def get_task(task_id):
    with _LOCK:
        return TASKS.get(task_id)


def _update(task_id, **kw):
    with _LOCK:
        if task_id in TASKS:
            TASKS[task_id].update(kw)


def _gc():
    """Drop tasks older than 30 minutes."""
    now = time.time()
    with _LOCK:
        for tid in [t for t, v in TASKS.items() if now - v.get("created", now) > 1800]:
            TASKS.pop(tid, None)


def _run(task_id, path, media="video"):
    _update(task_id, status="processing")
    try:
        if media == "image":
            result = _analyze_image(path, lambda p: _update(task_id, progress=p))
        else:
            result = _analyze(path, lambda p: _update(task_id, progress=p))
        _update(task_id, status="done", progress=1.0, result=result)
    except ImportError:
        _update(task_id, status="error",
                error="OpenCV is not installed on the server "
                      "(pip install opencv-python-headless).")
    except Exception as exc:
        _update(task_id, status="error", error=f"Analysis failed: {exc}")
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


def _load_face_cascade(cv2):
    """Load the Haar cascade defensively — slim OpenCV builds (or a conflicting
    headless/full double-install) may lack it. Returns None when unavailable;
    the analysis then reports face signals as skipped instead of crashing."""
    try:
        Cascade = getattr(cv2, "CascadeClassifier", None)
        data_dir = getattr(getattr(cv2, "data", None), "haarcascades", None)
        if not Cascade or not data_dir:
            return None
        xml = os.path.join(data_dir, "haarcascade_frontalface_default.xml")
        if not os.path.exists(xml):
            return None
        clf = Cascade(xml)
        return None if clf.empty() else clf
    except Exception:
        return None


def _analyze(path, progress_cb):
    import cv2  # noqa: delayed so app runs without cv2
    import numpy as np

    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise ValueError("Could not decode the video file.")
    frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 0
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    if frame_count < 8:
        cap.release()
        raise ValueError("Video too short to analyze (need at least 8 frames).")

    n_samples = min(24, frame_count)
    idxs = [round(i * (frame_count - 1) / (n_samples - 1)) for i in range(n_samples)]
    cascade = _load_face_cascade(cv2)

    laps, faces, frames = [], [], []
    for i, target in enumerate(idxs):
        cap.set(cv2.CAP_PROP_POS_FRAMES, target)
        ok, frame = cap.read()
        if not ok:
            continue
        small = cv2.resize(frame, (320, 240))
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        laps.append(float(cv2.Laplacian(gray, cv2.CV_64F).var()))
        detected = cascade.detectMultiScale(gray, 1.1, 5, minSize=(36, 36)) if cascade else ()
        faces.append({"t": round(target / fps, 2),
                      "count": int(len(detected)),
                      "boxes": [[int(x), int(y), int(w), int(h)] for x, y, w, h in detected[:1]]})
        frames.append(gray)
        progress_cb(0.15 + 0.7 * i / max(1, n_samples - 1))
    cap.release()

    if len(frames) < 6:
        raise ValueError("Not enough decodable frames.")

    a = np.array(laps)
    lap_mean, lap_std = float(a.mean()), float(a.std())
    uniformity = 1.0 - min(1.0, (lap_std / lap_mean) / 0.9) if lap_mean else 0.0

    face_counts = [f["count"] for f in faces]
    face_present = sum(1 for c in face_counts if c > 0) / len(face_counts)
    flickers = sum(1 for i in range(1, len(face_counts))
                   if (face_counts[i] > 0) != (face_counts[i - 1] > 0))
    face_sizes = [b["boxes"][0][2] for b in faces if b["boxes"]]
    size_drift = (float(np.std(face_sizes) / np.mean(face_sizes))
                  if len(face_sizes) > 3 else 0.0)

    diffs = [float(np.mean(cv2.absdiff(frames[i], frames[i - 1])))
             for i in range(1, len(frames))]
    jump_ratio = (sum(1 for d in diffs if d > np.mean(diffs) + 2.5 * np.std(diffs))
                  / len(diffs)) if diffs else 0.0

    # -------------------------------------------------- fuse into probability
    # Gate: uniformity is only a synthetic tell at LOW texture levels (flat,
    # even frames). Consistently sharp/noisy frames (lap_mean > 800) are normal
    # for low-light or compressed real footage — cap, don't flag.
    sharp_noise = lap_mean > 800
    s_uniform = min(uniformity, 0.35) if sharp_noise else uniformity
    s_flicker = min(1.0, flickers / 4.0)
    s_drift = min(1.0, size_drift * 2.2)
    s_jump = min(1.0, jump_ratio * 6.0)
    signals = [
        {"name": "Detail uniformity",
         "score": round(s_uniform * 100),
         "value": f"Laplacian-variance spread {lap_std:.1f} around mean {lap_mean:.1f}",
         "detail": ("Consistently sharp, grainy frames — typical of real low-light or "
                    "compressed camera footage, not a synthetic tell."
                    if sharp_noise else
                    "Frame sharpness is suspiciously uniform — generative video "
                    "often has an unnaturally even texture level."
                    if s_uniform > 0.55 else
                    "Detail levels fluctuate the way natural camera footage does.")},
        {"name": "Face stability",
         "score": round(s_flicker * 100),
         "value": f"faces in {round(face_present * 100)}% of sampled frames "
                  f"({flickers} flickers)",
         "detail": ("A face repeatedly vanishes/reappears between adjacent frames — "
                    "a classic face-swap failure mode."
                    if s_flicker > 0.4 else
                    "Face presence is temporally consistent.")},
        {"name": "Face geometry drift",
         "score": round(s_drift * 100),
         "value": f"bounding-box size cv={size_drift:.2f}",
         "detail": ("Face size/geometry jitters beyond natural head movement."
                    if s_drift > 0.45 else
                    "Face geometry moves plausibly across time.")},
        {"name": "Temporal discontinuities",
         "score": round(s_jump * 100),
         "value": f"{round(jump_ratio * 100)}% of sampled gaps are abrupt",
         "detail": ("Sudden content jumps that don't look like cuts — diffusion "
                    "models sometimes produce these at segment boundaries."
                    if s_jump > 0.3 else
                    "No unexplained temporal spikes detected.")},
    ]

    weights = {"Detail uniformity": 0.34, "Face stability": 0.26,
               "Face geometry drift": 0.22, "Temporal discontinuities": 0.18}
    if cascade is None:  # face signals unavailable → reweight the rest
        for s in signals:
            if s["name"] in ("Face stability", "Face geometry drift"):
                s.update({"skipped": True, "score": 0, "value": "skipped",
                          "detail": ("Face-cascade model unavailable on this server — "
                                     "signal skipped and excluded from the score.")})
                weights.pop(s["name"], None)
    wsum = sum(weights.values()) or 1.0
    probability = round(100 * sum(s["score"] / 100 * weights.get(s["name"], 0)
                                  for s in signals) / wsum, 1)

    timeline = []
    lap_lo, lap_hi = float(a.min()), float(a.max()) or 1.0
    for i, f in enumerate(faces):
        dev = 1 - (laps[i] - lap_lo) / max(lap_hi - lap_lo, 1e-6)
        timeline.append({"t": f["t"], "score": round(40 * dev + 30 *
                         (f["count"] == 0) + 20 * uniformity, 1)})

    if probability >= 65:
        band, tone = "High likelihood of AI generation / manipulation", "danger"
    elif probability >= 40:
        band, tone = "Some synthetic-media signals present", "warn"
    else:
        band, tone = "Few synthetic signals — looks consistent with real capture", "good"

    return {
        "ok": True,
        "ai_probability": probability,
        "band": band,
        "tone": tone,
        "confidence": "low-to-medium (signal heuristics, not a trained model)",
        "stats": {
            "frames_sampled": len(frames),
            "duration_s": round(frame_count / fps, 1),
            "fps": round(fps, 1),
            "faces_detected_pct": round(face_present * 100),
        },
        "signals": signals,
        "timeline": timeline,
        "disclaimer": ("Heuristic signal analysis only — state-of-the-art generators "
                       "can pass these checks and heavily compressed real video can "
                       "trip them. Use as one signal among many, never as proof."),
    }


def _analyze_image(path, progress_cb):
    """Single-image AI-generation signal scan.

    Videos give us temporal signals; a photo gives only spatial ones, so this
    uses three independent spatial tells and is explicitly lower-confidence:

      * tile sharpness evenness – generative images tend to have globally-even
        detail; camera shots have busy + flat regions
      * sensor-noise floor      – real sensors leave fine-grain noise; diffusion
        output is often over-smooth (JPEG recompression can mimic this!)
      * face check              – Haar-cascade context (informational)

    Probabilities + explanations, never a verdict.
    """
    import cv2  # noqa: delayed so app runs without cv2
    import numpy as np

    img = cv2.imread(path)
    if img is None:
        raise ValueError("Could not decode the image file — it may be corrupt, "
                         "or actually a video with an image extension.")
    progress_cb(0.2)
    h, w = img.shape[:2]
    scale = 640.0 / max(h, w)
    if scale < 1.0:
        img = cv2.resize(img, (int(w * scale), int(h * scale)))
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    progress_cb(0.4)

    # ---- signal 1: tile sharpness evenness
    TH, TW = 4, 4
    tiles = []
    for r in range(TH):
        for c in range(TW):
            t = gray[r * gray.shape[0] // TH:(r + 1) * gray.shape[0] // TH,
                     c * gray.shape[1] // TW:(c + 1) * gray.shape[1] // TW]
            if t.size:
                tiles.append(float(cv2.Laplacian(t, cv2.CV_64F).var()))
    a = np.array(tiles)
    lap_mean, lap_std = float(a.mean()), float(a.std())
    cv_ratio = lap_std / lap_mean if lap_mean else 0.0
    uniformity = max(0.0, 1.0 - min(1.0, cv_ratio / 1.1))
    sharp_noise = lap_mean > 1200  # grainy/sharp → evenly-high detail is natural
    s_uniform = min(uniformity, 0.35) if sharp_noise else uniformity
    progress_cb(0.65)

    # ---- signal 2: sensor-noise floor
    blur = cv2.GaussianBlur(gray, (3, 3), 0)
    noise = float(np.mean(np.abs(gray.astype(np.float32) - blur.astype(np.float32))))
    s_smooth = 0.75 if noise < 1.1 else 0.45 if noise < 2.0 else 0.15 if noise < 3.0 else 0.05
    progress_cb(0.8)

    # ---- face context
    cascade = _load_face_cascade(cv2)
    detected = cascade.detectMultiScale(gray, 1.1, 5, minSize=(32, 32)) if cascade else ()
    n_faces = int(len(detected))

    signals = [
        {"name": "Detail evenness",
         "score": round(s_uniform * 100),
         "value": f"tile sharpness cv={cv_ratio:.2f} across {len(tiles)} tiles",
         "detail": ("Detail level is unusually even everywhere — generative images often "
                    "keep one uniform texture across the whole frame."
                    if s_uniform > 0.55 else
                    "Consistently sharp/grainy throughout — typical of a real high-ISO or "
                    "compressed photo, not a synthetic tell."
                    if sharp_noise else
                    "Detail varies across the image the way real camera shots do.")},
        {"name": "Noise floor",
         "score": round(s_smooth * 100),
         "value": f"residual noise level {noise:.1f}",
         "detail": ("Very low fine-grain noise — over-smooth surfaces are common in "
                    "generated images (note: heavy re-saving/beauty filters can do this too)."
                    if s_smooth > 0.5 else
                    "A natural level of sensor-style grain is present.")},
        {"name": "Face context",
         "score": 0, "skipped": True,
         "value": f"{n_faces} face(s) detected",
         "detail": ("Face present — check eyes, teeth, earrings and background lines by eye; "
                    "they remain the most reliable deepfake tells." if n_faces else
                    "No face found — this signal is informational only and never scored.")},
    ]
    weights = {"Detail evenness": 0.6, "Noise floor": 0.4}
    probability = round(100 * sum(s["score"] / 100 * weights[s["name"]] for s in signals
                                  if s["name"] in weights), 1)

    if probability >= 65:
        band, tone = "High likelihood of AI generation", "danger"
    elif probability >= 40:
        band, tone = "Some synthetic-image signals present", "warn"
    else:
        band, tone = "Few synthetic signals — looks consistent with a real photo", "good"
    progress_cb(0.95)

    return {
        "ok": True, "media": "image",
        "ai_probability": probability, "band": band, "tone": tone,
        "confidence": "low (single-image heuristics — weaker than video signals)",
        "stats": {"frames_sampled": 1, "width": w, "height": h,
                  "faces_detected_pct": 100 if n_faces else 0},
        "signals": signals,
        "timeline": [{"t": 0, "score": probability}],
        "disclaimer": ("Single-image heuristics are weak evidence: modern generators pass "
                       "them easily, and beauty filters / recompression trip them. Never "
                       "treat this as proof — cross-check with reverse image search."),
    }
