from PIL import Image
import os
root = r"C:\Users\balla\Documents\SideraleDrive"
img = Image.open(os.path.join(root, "assets", "brand", "icon.png")).convert("RGBA")
img = img.resize((1024, 1024), Image.LANCZOS)
img.save(os.path.join(root, "build", "icon.png"))
img.save(os.path.join(root, "build", "icon.ico"), format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
print("ico written", os.path.getsize(os.path.join(root, "build", "icon.ico")))
