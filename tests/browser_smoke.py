from pathlib import Path
from playwright.sync_api import sync_playwright
import os
import re
import base64
import json

root = Path(__file__).resolve().parents[1]
mock = '''window.io = () => { const handlers = {}; window.pushState = state => handlers.state(state); return {connected:true,on:(name,fn)=>handlers[name]=fn,timeout(){return this},emit(name,data,ack){window.lastCommand=data;ack(null,{ok:true,token:'test'})}} };'''

def test_html(initial_view=None):
    html = (root/'public/index.html').read_text()
    html = html.replace('<link rel="stylesheet" href="/styles.css">', '<style>'+(root/'public/styles.css').read_text()+'</style>')
    images = {"/cards/"+p.name: "data:image/png;base64,"+base64.b64encode(p.read_bytes()).decode() for p in (root/"public/cards").glob("*.png")}
    scripts = ["const testImages = "+json.dumps(images)+";"]
    for name in ['src/game/cards.js','src/game/melds.js','public/card-art.js','public/app.js']:
        source = (root/name).read_text()
        source = re.sub(r'^import .*?;\n','',source,flags=re.M).replace('export ','')
        scripts.append(source.replace("image.src = cardImagePath(card);", "image.src = testImages[cardImagePath(card)];"))
    shim = "Object.defineProperty(window,'sessionStorage',{value:{getItem(){return null},setItem(){},removeItem(){}}});"
    shim += "const stored = "+json.dumps({'rumi-card-view':initial_view} if initial_view else {})+"; Object.defineProperty(window,'localStorage',{value:{getItem(k){return stored[k]??null},setItem(k,v){stored[k]=v}}});"
    return html.replace('<script src="/socket.io/socket.io.js"></script>', '<script>'+shim+mock+'</script>').replace('<script type="module" src="/app.js"></script>', '<script>'+'\n'.join(scripts)+'</script>')

def card(i, r, s='oro'):
    return dict(id=i, r=r, s=s)

j = card(30, 0, 'joker')
natural = card(4, 6, 'basto')
a, b = card(7, 8), card(8, 9)
real = [card(1, 6), card(2, 6, 'copa'), card(3, 6, 'espada')]
kind = dict(type='set', rank=6, jokerSuits={'30':'basto'})
state = dict(revision=1, me='a', hostId='a', players=[dict(id='a', name='Ana', count=3, bot=False, connected=True), dict(id='b', name='IA', count=4, bot=True, connected=False)], game=dict(hand=[natural,a,b], groups=[dict(kind=kind,cards=real+[j])],stockCount=50,discard=None,discardCount=0,turn='a',phase='play',winner=None,log=[],drawnId=4,requiredJokerId=None))

def visible_in_viewport(page, locator):
    box = locator.bounding_box()
    size = page.viewport_size
    return box and box['x'] >= -1 and box['y'] >= -1 and box['x']+box['width'] <= size['width']+1 and box['y']+box['height'] <= size['height']+1

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':1000,'height':800})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_content(test_html())
    page.wait_for_function('typeof window.pushState === "function"')
    page.evaluate('state=>window.pushState(state)',state)
    assert page.locator('#hand .drawn').count()==1
    assert '6 de bastos' in page.locator('#hand .drawn').get_attribute('title')
    page.locator('#openMenu').click(); page.locator('#sortSuit').click()
    assert not page.locator('#settings').is_visible()
    assert page.locator('#hand .drawn').count()==1
    page.locator('#hand .drawn').click(); page.get_by_role('button',name='Sustituir comodín').click()
    assert page.evaluate('window.lastCommand.action')==dict(type='joker',target=0,id=4,jokerId=30,choice='take')
    state['revision']=2; state['game'].update(hand=[j,a,b],groups=[dict(kind=dict(type='set',rank=6,jokerSuits={}),cards=real+[natural])],drawnId=None,requiredJokerId=30)
    page.evaluate('state=>window.pushState(state)',state)
    assert page.locator('#hand .card.required-joker.selected').count()==1
    assert page.locator('#discard').is_disabled()
    assert page.locator('#closedGroups .closed-chip').get_attribute('title')=='Cuarteto cerrado de 6'
    assert page.locator('#groups .card').count()==0
    assert page.get_by_role('button',name='Añadir seleccionadas').count()==0
    page.locator('#hand .card.required-joker').click(); assert page.locator('#hand .card.required-joker.selected').count()==1
    page.locator('#hand .card').nth(1).click(); page.locator('#hand .card').nth(2).click(); page.locator('#meld').click()
    assert set(page.evaluate('window.lastCommand.action.ids'))=={30,7,8}
    print('Interacción: comodín obligatorio, marca de robo, ordenación oculta y cuarteto compacto correctos.')
    state['players'] += [dict(id='c',name='Jugador muy largo de prueba',count=10,bot=False,connected=True),dict(id='d',name='IA 2',count=8,bot=True,connected=True)]
    closed = state['game']['groups'][0]
    run = dict(kind=dict(type='run',suit='oro',start=1),cards=[card(40+i,1+i) for i in range(8)])
    other = dict(kind=dict(type='set',rank=5,jokerSuits={}),cards=[card(60,5),card(61,5,'basto'),card(62,5,'copa')])
    hand = [card(80+i,i%13+1,['oro','copa','espada','basto'][i%4]) for i in range(13)] + [j]
    state['game'].update(hand=hand,groups=[closed,run,other],drawnId=80,requiredJokerId=None,discard=card(70,7,'espada'),discardCount=1)
    page.evaluate('state=>window.pushState(state)',state)
    page.locator('#clear').click()
    page.locator('#openMenu').click(); page.locator('#sortRank').click()
    page.locator('#connection').evaluate("e=>e.textContent='Conectado'")
    page.locator('#hand .card[aria-label="9 de oros"]').click()
    page.locator('#groups .group').first.get_by_role('button',name='Añadir seleccionadas').click()
    assert page.evaluate('window.lastCommand.action.target')==1
    page.locator('#clear').click() if page.locator('#clear').is_enabled() else None
    for w,h in [(320,568),(360,640),(390,844),(430,932),(768,600),(844,390),(568,320),(1280,720)]:
        page.set_viewport_size(dict(width=w,height=h))
        assert page.locator('#hand .card-symbol').count() == 14
        assert page.locator('#hand img').count() == 0
        assert page.locator('#hand .card-index').all_text_contents() == ['★', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2', 'A']
        assert page.evaluate('document.documentElement.scrollHeight <= innerHeight+1 && document.documentElement.scrollWidth <= innerWidth+1'), (w,h,'page overflow')
        for selector in ['#opponents','#piles','#meld','#discard','#clear','#hand .card:last-child']:
            assert visible_in_viewport(page,page.locator(selector)), (w,h,selector)
        sizes=page.locator('#hand').evaluate('e=>({h:e.clientHeight,sh:e.scrollHeight,w:e.clientWidth,sw:e.scrollWidth})')
        assert sizes['sh']<=sizes['h']+1 and sizes['sw']<=sizes['w']+1,(w,h,sizes)
        assert not page.locator('#sortRank').is_visible()
        print(f'{w}×{h}: sin scroll de página ni mano de 14 cartas; controles visibles.')
    page.set_viewport_size(dict(width=390,height=844))
    page.locator('#hand .drawn').click()
    selected_before = page.locator('#hand .selected').count()
    command_before = page.evaluate('window.lastCommand')
    page.locator('#openMenu').click(); page.locator('#viewReal').click()
    page.wait_for_function("document.querySelectorAll('#hand .real-face').length === 14")
    assert page.locator('#hand .selected').count() == selected_before
    assert page.locator('#hand .drawn').count() == 1
    assert page.evaluate('window.lastCommand') == command_before
    assert page.evaluate("localStorage.getItem('rumi-card-view')") == 'real'
    assert page.locator('#piles .real-face').count() == 2
    for w,h in [(320,568),(360,640),(390,844),(430,932),(768,600),(844,390),(568,320),(1280,720)]:
        page.set_viewport_size(dict(width=w,height=h))
        assert page.evaluate('document.documentElement.scrollHeight <= innerHeight+1 && document.documentElement.scrollWidth <= innerWidth+1')
        assert visible_in_viewport(page,page.locator('#hand .card:last-child'))
        assert visible_in_viewport(page,page.locator('#discard'))
    saved_view = page.evaluate("localStorage.getItem('rumi-card-view')")
    page.close()
    page = browser.new_page(viewport={'width':390,'height':844})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_content(test_html(saved_view)); page.evaluate('state=>window.pushState(state)',state)
    page.wait_for_function("document.querySelectorAll('#hand .real-face').length === 14")
    page.locator('#openMenu').click(); assert page.locator('#viewReal').get_attribute('aria-pressed') == 'true'
    page.locator('#viewSimple').click()
    assert page.locator('#hand img').count() == 0
    assert page.evaluate("localStorage.getItem('rumi-card-view')") == 'simple'
    print('Vistas: cambio local, selección, borde de robo, persistencia y 8 tamaños en ambas vistas correctos.')
    page.set_viewport_size(dict(width=390,height=844))
    state['game']['groups']=[closed]+[dict(kind=dict(type='run',suit='oro',start=1),cards=[card(100+10*i+k,k+1) for k in range(8)]) for i in range(10)]
    page.evaluate('state=>window.pushState(state)',state)
    assert page.locator('#tableScroll').evaluate('e=>e.scrollHeight>e.clientHeight')
    assert visible_in_viewport(page,page.locator('#discard'))
    assert not errors,errors
    browser.close()
print('Mesa extensa: desplazamiento interno sin ocultar mano ni acciones. Socket.IO simulado.')
