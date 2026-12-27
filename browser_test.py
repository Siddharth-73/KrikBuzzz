import os
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROME_PATH'))
 page=b.new_page(viewport={'width':360,'height':780})
 page.on('pageerror',lambda e:print(e))
 page.set_default_timeout(15000)
 page.goto(os.getenv('APP_URL','http://localhost:3000'))
 page.wait_for_selector('h1')
 for width in [320,360,390,430,768,1024,1440]:
  page.set_viewport_size({'width':width,'height':800})
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 page.set_viewport_size({'width':360,'height':780})
 def click(s):page.get_by_role('button',name=s,exact=True).click()
 click('Sign in');click('Create account')
 import time
 for name,val in [('name','Sid'),('email',str(time.time())+'@demo.in'),('password','Cricket12')]:page.fill('input[name='+name+']',val)
 click('Join');page.wait_for_selector('dialog',state='detached')
 click('6-10');page.get_by_text('Locked in',exact=False).wait_for()
 click('Chat');page.fill('input[name=entry]','great shot');click('Send');page.get_by_text('great shot',exact=False).first.wait_for()
 click('Ask');page.fill('input[name=entry]','Who is the top scorer?');click('Send');page.get_by_text('leads with',exact=False).wait_for()
 print('UI passed')
