# Takes the pictures of the README from index.html
import os
from playwright.sync_api import sync_playwright
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
with sync_playwright() as p:
    b=p.chromium.launch(); g=b.new_page(viewport={'width':1280,'height':860},device_scale_factor=2)
    g.goto('file://'+os.path.abspath(root+'/index.html')); g.wait_for_timeout(1900)
    g.click('[data-key=copies]'); g.wait_for_timeout(300); g.screenshot(path=root+'/docs/page.png')
    g.set_viewport_size({'width':1280,'height':640}); g.click('[data-key=copies]')
    g.evaluate("""()=>{document.querySelector('.controls').remove();document.querySelector('.notes').remove();document.querySelector('.facts').remove();document.querySelector('.key').remove();
      [...document.querySelectorAll('.tag')].slice(5).forEach(t=>t.remove());document.querySelector('.lane').style.marginTop='-6px'}""")
    g.wait_for_timeout(200); g.screenshot(path=root+'/docs/social.png'); b.close()
