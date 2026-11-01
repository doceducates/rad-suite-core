import os
import sys
import json
import numpy as np
import torch
from scipy.io import wavfile
from transformers import AutoProcessor, AutoModelForCTC

# Model snapshot directory with forward slashes
MODEL_DIR = 'E:/AI/models/unsloth/hub/models--gabrielbuzzi--medasr-public/snapshots/451cc51bc24aa1b5abec8e87fb32e0b009be46d9'

def clean_medasr_text(raw_text: str) -> str:
    """Normalizes MedASR spoken punctuation and structural tags into clean clinical text."""
    cleaned = raw_text.replace('</s>', '').strip()
    # Replace punctuation tags
    cleaned = cleaned.replace('{period}', '. ')
    cleaned = cleaned.replace('{comma}', ', ')
    cleaned = cleaned.replace('{colon}', ': ')
    cleaned = cleaned.replace('{semicolon}', '; ')
    cleaned = cleaned.replace('{new paragraph}', '\n\n')
    cleaned = cleaned.replace('{new line}', '\n')
    cleaned = cleaned.replace('{question mark}', '? ')
    # Clean up double spaces and spacing before punctuation
    import re
    cleaned = re.sub(r'\s+([.,:;?!])', r'\1', cleaned)
    cleaned = re.sub(r' {2,}', ' ', cleaned)
    return cleaned.strip()

def transcribe(wav_path: str):
    if not os.path.exists(wav_path):
        return {"success": False, "error": f"Audio file not found: {wav_path}"}

    try:
        processor = AutoProcessor.from_pretrained(MODEL_DIR, local_files_only=True)
        device = 'cuda' if torch.cuda.is_available() else 'cpu'
        model = AutoModelForCTC.from_pretrained(MODEL_DIR, local_files_only=True).to(device)
        model.eval()

        sr, audio = wavfile.read(wav_path)
        if audio.dtype == np.int16:
            audio = audio.astype(np.float32) / 32768.0
        elif audio.dtype == np.int32:
            audio = audio.astype(np.float32) / 2147483648.0

        if len(audio.shape) > 1:
            audio = audio.mean(axis=1)

        inputs = processor(audio, sampling_rate=sr, return_tensors='pt').to(device)

        with torch.no_grad():
            logits = model(**inputs).logits

        predicted_ids = torch.argmax(logits, dim=-1)
        raw_transcription = processor.batch_decode(predicted_ids)[0]
        cleaned_text = clean_medasr_text(raw_transcription)

        return {
            "success": True,
            "device": device,
            "raw": raw_transcription,
            "text": cleaned_text
        }
    except Exception as e:
        return {"success": False, "error": str(e)}

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(json.dumps({"success": False, "error": "Usage: python transcribe_audio.py <path_to_wav>"}))
        sys.exit(1)

    target_wav = sys.argv[1]
    res = transcribe(target_wav)
    print(json.dumps(res, indent=2))
