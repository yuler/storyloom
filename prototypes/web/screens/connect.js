SCREENS.connect = ()=>({
 title:'确认 Colab 会话',sub:'3 镜待运行　 /　 申请成功后已占卡　 ·　 余额 68 CU',
 section:'已连接　 /　 Google Colab CLI',
 items:[['01','申请 GPU','L4 → A100 回退','已申请'],['或','接入已有会话','填会话名，验证后复用','未选'],['02','sl-e01','L4 · 会话验证成功','已占用'],['03','本批 S01 – S03','串行 · 逐镜下载','待启动']],focus:2,
 fields:[field('单号　 /　 会话名　　复制',cmd('sl-e01')),field('CLI 申请记录',cmd('colab new -s sl-e01 --gpu L4')),field('本次预算　 ·　 12 CU','每镜后核算，达限释放 GPU')],
 other:'停止并释放',action:'开始运行 3 镜',notes:['已有会话跳过申请，核对后接入','正常跑完保留会话，仍需手动停卡']
})
