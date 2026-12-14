"""Create a geometric interaction fixture. No reference image is read."""
from pathlib import Path
from PIL import Image, ImageDraw

def make_demo(path):
    image=Image.new('RGBA',(220,265),(220,225,230,255))
    draw=ImageDraw.Draw(image)
    for x in range(0,220,20):
        draw.line((x,0,x,265),fill=(204,210,218,255))
    for y in range(0,265,20):
        draw.line((0,y,220,y),fill=(204,210,218,255))
    # Three ribbons with different widths, curvature, and overlap. Not a person.
    draw.polygon([(42,25),(70,25),(75,62),(95,102),(99,145),(85,198),(61,229),(49,216),(64,182),(75,143),(70,111),(52,77)],fill=(66,116,140,255),outline=(27,55,75,255))
    draw.line([(57,31),(61,72),(82,109),(86,145),(73,193),(56,220)],fill=(124,181,197,255),width=3)
    draw.polygon([(112,28),(140,31),(131,77),(141,120),(152,155),(147,191),(126,234),(110,222),(125,186),(128,159),(116,125),(109,82)],fill=(166,107,86,255),outline=(88,55,49,255))
    draw.line([(125,37),(122,82),(129,125),(139,161),(135,190),(118,225)],fill=(221,170,135,255),width=3)
    draw.polygon([(163,59),(177,61),(166,97),(175,129),(181,164),(171,197),(160,194),(168,164),(163,133),(153,99)],fill=(89,118,88,255),outline=(47,71,48,255))
    image.save(path)

if __name__=='__main__':
    destination=Path(__file__).resolve().parent/'demo_fixture.png'
    if destination.exists():
        raise SystemExit('demo_fixture.png already exists; keep it or remove it deliberately before regenerating.')
    make_demo(destination)
    print(destination.name)
