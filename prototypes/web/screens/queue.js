SCREENS.queue = ()=>({
 title:'检查连线与入队范围',sub:'首帧 → 分镜 → 视频　 /　 选中 3 镜　 ·　 13 秒　 ·　 导出 job.json',
 section:'S02　 /　 分镜属性',
 items:shotRows([['首帧 01 → i2v','✓ 就绪'],['小满 · 首帧 02 → i2v','✓ 就绪'],['首帧 03 → i2v','✓ 就绪'],['缺首帧 · 改模式 ⌄','暂不入队']],[1,2,3,'x']),focus:1,
 fields:[field('输入　 /　 手动切换 ⌄','图生视频　 ·　 文生　 ·　 角色参考'),field('分集继承项目设置　 ·　 单镜覆盖','4 秒　 /　 24 fps　 /　 随机种子'),field('最终视频提示词','水彩动画，少女回头，暖色灯光')],
 other:'编辑连线',action:'3 镜加入队列',notes:['手选模式优先，角色参考最多 4 张','入队保存参数，此时不申请卡']
})

// A06 follows the assets attached to one shot, including the unused reference.
function shotGraph(){
  const node=(cls,label,content)=>`<div class="asset ${cls}"><b>${label}</b>${content}</div>`
  return `<div class="links">
    <svg viewBox="0 0 544 350" preserveAspectRatio="none">
      <path stroke-dasharray="5 6" d="M140 74 C188 74 160 140 190 140"/>
      <path d="M140 249 C188 249 160 197 190 197 M354 176 H404"/>
      <path d="M180 191 l10 6 -10 6 M394 170 l10 6 -10 6"/>
    </svg>
    ${node('ref','角色 · 小满',art('p')+'<small>仅供外部生图</small>')}
    ${node('still','首帧 · 02',art(2)+'<small>已绑定</small>')}
    ${node('core','S02　少女回头','<small>i2v　 /　 4 秒</small>'+lines+tag('✓ 已选择'))}
    ${node('clip','视频 · v1',art('x')+'<small>待入队</small>')}
    <div class="strip">✓ S01　　 ✓ S02　　 ✓ S03　　 □ S04 缺图</div>
  </div>`
}
