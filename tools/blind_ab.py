#!/usr/bin/env python3
"""
Blind A/B Visual Judge Preparation & Unblinding Tool for NEON OUROBOROS Gauntlet Loop.

Creates strictly anonymized, resolution-matched (1280x720 PNG), metadata-stripped
Candidate_A.png and Candidate_B.png from one game capture and one real commercial
AAA reference screenshot, recording the secret mapping in answer_key.json.
"""
import argparse
import json
import os
import secrets
from PIL import Image, ImageOps

def normalize_frame(src_path: str, dst_path: str, size=(1280, 720)):
    im = Image.open(src_path).convert("RGB")
    fitted = ImageOps.fit(im, size, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
    # Save with zero metadata / EXIF so filenames & headers leak nothing
    fitted.save(dst_path, format="PNG", optimize=True)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--ours", required=True, help="Path to our game capture PNG")
    p.add_argument("--ref", required=True, help="Path to commercial AAA reference screenshot")
    p.add_argument("--out-dir", required=True, help="Directory to write blinded pair")
    p.add_argument("--round", required=True, help="Round label (e.g., r1-v1)")
    args = p.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    ours_is_a = secrets.choice([True, False])

    cand_a = os.path.join(args.out_dir, "Candidate_A.png")
    cand_b = os.path.join(args.out_dir, "Candidate_B.png")

    if ours_is_a:
        normalize_frame(args.ours, cand_a)
        normalize_frame(args.ref, cand_b)
        mapping = {"Candidate_A": "ours", "Candidate_B": "reference"}
    else:
        normalize_frame(args.ref, cand_a)
        normalize_frame(args.ours, cand_b)
        mapping = {"Candidate_A": "reference", "Candidate_B": "ours"}

    # Also build a clean unlabeled side-by-side image (A left, B right) for quick scan
    im_a = Image.open(cand_a)
    im_b = Image.open(cand_b)
    sbs = Image.new("RGB", (im_a.width + im_b.width + 16, im_a.height), (12, 12, 16))
    sbs.paste(im_a, (0, 0))
    sbs.paste(im_b, (im_a.width + 16, 0))
    sbs_path = os.path.join(args.out_dir, "SideBySide_AB.png")
    sbs.save(sbs_path, format="PNG", optimize=True)

    key = {
        "round": args.round,
        "mapping": mapping,
        "oursSource": os.path.abspath(args.ours),
        "refSource": os.path.abspath(args.ref),
        "candidateA": os.path.abspath(cand_a),
        "candidateB": os.path.abspath(cand_b),
        "sideBySide": os.path.abspath(sbs_path),
    }
    key_path = os.path.join(args.out_dir, "answer_key.json")
    with open(key_path, "w") as f:
        json.dump(key, f, indent=2)

    print(json.dumps({
        "round": args.round,
        "candidateA": key["candidateA"],
        "candidateB": key["candidateB"],
        "sideBySide": key["sideBySide"],
        "answerKey": os.path.abspath(key_path),
    }, indent=2))

if __name__ == "__main__":
    main()
