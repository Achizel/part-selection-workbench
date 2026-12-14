"""Rebuild the low-resolution working derivative from the included original."""
from pathlib import Path
from PIL import Image, ImageOps

root=Path(__file__).resolve().parent.parent
source=root/'assets/sample-illustration-original.png'
target=root/'assets/sample-illustration.png'
if __name__=='__main__':
    if target.exists():
        raise SystemExit('Working image already exists. Keep it or move it aside deliberately before rebuilding.')
    with Image.open(source) as image:
        result=ImageOps.pad(image.convert('RGB'),(220,265),method=Image.Resampling.LANCZOS,color=(211,211,211))
        result.save(target)
    print(target.name)
