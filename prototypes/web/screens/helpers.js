window.SCREENS = {}
const lines = '<div class="bars"><i></i><i></i></div>'
const field = (name,value)=>`<div class="field"><small>${name}</small><strong>${value}</strong></div>`
const tag = text=>`<span class="sl-tag">${text}</span>`
const cmd = text=>`<span class="code">${text}</span>`
const art = n=>`<div class="art art${n}">${n==='x'?'＋':n==='p'?'◉':''}</div>`
const shots=['雨夜站台','少女回头','车灯亮起','列车进站']
const shotRows=(info,images=[])=>shots.map((s,i)=>['S0'+(i+1),s,...info[i],images[i]])
function draw(i,d){
  const {title,sub,items,fields,action,other,notes}=d
  const pin=n=>`<span class="pin pin-r" data-note="${notes[n-1]}">${n}</span>`
  const cards=items.map(([id,label,desc,state,img],j)=>`
    <div class="sl-item ${j===(d.focus??0)?'chosen':''}">
      <div class="sl-id">${id}</div>${img?art(img):''}
      <div class="sl-copy"><strong>${label}</strong><small>${desc}</small></div>
      ${tag(state)}
    </div>`).join('')
  const active=i===6||i===7||i===8
  const tree=`<div class="tree"><b>项目　 ＋</b><div class="branch">⌄　海雾来信</div>
    <b class="highlight">　 第 1 集</b><small>　 ＋ 下一集</small><br>›　冬日手记<br><br>
    <b>角色库　＋</b><div class="branch">◉　小满</div>◌　阿舟</div>`
  const graph=ROWS[i].id==='queue' ? shotGraph() : `<div class="sl-grid"><svg viewBox="0 0 500 320" preserveAspectRatio="none"><path d="M195 80 H305 M195 240 H305 M305 80 C190 80 310 240 195 240"/></svg>${cards}</div>`
  const form=`<div class="sl-form"><div class="sl-kicker">${d.section}${pin(1)}</div>${fields.join('')}
    <div class="sl-actions"><span>${other}</span><b>${action}</b>${pin(2)}</div></div>`
  const heading=`<div class="sl-heading"><h2>${title}</h2><small>${sub}</small></div>`
  const content=`${tree}<div class="sl-dots">${heading}${graph}<div class="sl-tools">＋ 节点　 /　 整理　　−　 85%　 ＋</div></div>${form}`
  const html=`<div class="studio sl-A">
    <div class="sl-top"><b><em>◩</em> Storyloom</b>　 /　 ${i?'海雾来信　 /　 第 1 集 ⌄':'我的项目'}<span></span>画布　　${tag(active?'● L4 占用中':'本地已保存')}</div>
    <div class="sl-work">${content}</div>
    <div class="sl-foot"><b>≡　队列　${i<6?'0':i===6?'3 待运行':i===7?'1 运行中 · 1 等待':'已完成'}</b><span></span>${active?'sl-e01　 /　 L4　 ·　 '+['0.1','2.4','4.8'][i-6]+' / 12 CU　　停止并释放 GPU':'Colab 未连接　　⌃'}</div>
  </div>`
  return BOARD.frame('browser',html,{url:'127.0.0.1:5173 / '+ROWS[i].id})+
    `<div class="note">①　${notes[0]}　　　 ②　${notes[1]}</div>`
}
