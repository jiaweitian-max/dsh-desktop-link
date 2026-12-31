window.__ModuleLoader__.load({
  id:'dsh-desktop-link',
  factory(require){
    const React=require('react'),h=React.createElement;
    const NS='desktopLink';
    const dictionaries={
      zh:{title:'远程桌面',subtitle:'Desktop Link · macOS / Windows 有人值守 · 复用 Remote 连接',setup:'1 · 复用现有 Remote',enableEndpoint:'开启本机桌面端点',reconnectEndpoint:'重新连接本机端点',disableEndpoint:'关闭本机端点',reuseRemote:'复用 Remote 连接',endpointTip:'被控电脑先开启本机端点；在它的 Remote 设置中允许预览端口 58901 并保存。控制端先用现有 Remote 连接这台电脑，再点击复用连接。无需另建服务器或填写密钥。',endpointOn:'本机端点已开启 · 127.0.0.1:58901',endpointOff:'本机端点未开启',remoteReady:'Remote 已连接目标',remoteMissing:'请先在 Remote 中连接目标电脑',url:'服务地址',token:'连接密钥（至少 32 字符）',save:'保存连接设置',connect:'连接服务',disconnect:'断开服务',online:'已连接',offline:'未连接',identity:'本机设备指纹',copy:'复制',devices:'2 · 控制其他电脑',noDevices:'复用 Remote 后，目标电脑的桌面身份会显示在这里。两端都需安装 Desktop Link，且仍需双方核对桌面指纹。',trust:'核对后信任',untrust:'撤销信任',view:'请求只看',control:'请求控制',trusted:'已信任',notTrusted:'未信任',confirmTrust:'请通过另一种可信方式与对方核对完整指纹。确认两端显示一致后再信任；设备名称不是身份证明。',requests:'3 · 接受远程协助',select:'选择显示器',allowView:'允许只看',allowControl:'允许控制',deny:'拒绝',stop:'停止共享 / 观看',sharing:'正在共享本机桌面',watching:'正在观看远端桌面',waiting:'等待对方本机确认…',waitingFrame:'等待第一帧…',notice:'默认不共享。每次共享必须本机确认；关闭此页面、失去连接或心跳超时会停止。JPEG 桌面帧通过现有 Remote 通道转发，线路由 Remote 选择。桌面权限独立确认，不含音频、剪贴板或无人值守。',permission:'每次共享都需本机原生确认。macOS 按需请求录屏 / 辅助功能；Windows 使用普通用户桌面，不支持 UAC、锁屏或登录。',capability:'本机被控能力',helperMissing:'本机 helper 不可用；仍可观看另一台已共享电脑。请安装完整预编译包。',roleTip:'停止当前会话后可交换角色，不需重装。反向控制仍须另一端重新本机批准。',viewerTip:'点击画面获得键盘焦点；Esc 或切换应用立即停止。只看模式不发送输入。',loadSources:'读取显示器',busy:'处理中…',error:'操作失败',settingsSaved:'设置已保存；可点击连接服务。',trustSaved:'信任已保存；对方也需核对并信任本机。',frameStale:'画面暂未更新',session:'桌面会话',modeView:'只看',modeControl:'控制',serverHint:'跨电脑需使用自行部署的 wss:// 服务；127.0.0.1 仅用于同机测试。',approval:'请到本机原生弹窗中确认本次共享。',inputOverflow:'输入积压过多，已停止控制以保障安全。'},
      en:{title:'Remote desktop',subtitle:'Desktop Link · Attended macOS / Windows · Existing Remote connection',setup:'1 · Reuse existing Remote',enableEndpoint:'Enable local desktop endpoint',reconnectEndpoint:'Reconnect local endpoint',disableEndpoint:'Disable local endpoint',reuseRemote:'Reuse Remote connection',endpointTip:'On the controlled computer, enable this endpoint and explicitly allow preview port 58901 in its Remote settings. On the viewer, connect that computer in Remote, then reuse the connection. No extra server or shared secret is needed.',endpointOn:'Local endpoint enabled · 127.0.0.1:58901',endpointOff:'Local endpoint disabled',remoteReady:'Remote target connected',remoteMissing:'Connect a target in Remote first',url:'Relay URL',token:'Connection secret (at least 32 characters)',save:'Save connection settings',connect:'Connect relay',disconnect:'Disconnect',online:'Connected',offline:'Disconnected',identity:'This device fingerprint',copy:'Copy',devices:'2 · Control another computer',noDevices:'Reuse Remote to discover the target desktop identity. Install Desktop Link on both and still verify each other’s desktop fingerprints.',trust:'Verify and trust',untrust:'Revoke trust',view:'Request view',control:'Request control',trusted:'Trusted',notTrusted:'Untrusted',confirmTrust:'Compare the complete fingerprint with the other computer through a trusted independent channel. Trust only after both match; a device name is not proof of identity.',requests:'3 · Accept remote assistance',select:'Choose a display',allowView:'Allow view',allowControl:'Allow control',deny:'Deny',stop:'Stop sharing / viewing',sharing:'Sharing this desktop',watching:'Viewing remote desktop',waiting:'Waiting for local confirmation on the other computer…',waitingFrame:'Waiting for the first frame…',notice:'Sharing is off by default and requires local confirmation every time. Closing this panel, losing the connection or heartbeat expiry stops it. JPEG frames use Remote’s existing encrypted forwarding; Remote selects the network path. Desktop approval remains separate. No audio, clipboard or unattended access.',permission:'A native confirmation appears on the controlled computer; screen recording / accessibility permissions are requested only when needed.',viewerTip:'Click the image for keyboard focus; Esc or switching applications stops the session. View-only never sends input.',loadSources:'Load displays',busy:'Working…',error:'Operation failed',settingsSaved:'Settings saved. Connect when ready.',trustSaved:'Trust saved. The other computer must also verify and trust this one.',frameStale:'No recent frame',session:'Desktop session',modeView:'View only',modeControl:'Control',serverHint:'Across computers use your own wss:// relay; 127.0.0.1 is for same-machine tests only.',approval:'Confirm this share in the native dialog on this computer.',inputOverflow:'Input queue is full; control stopped for safety.'}
    };
    Object.assign(dictionaries.en,{permission:'Each share needs native local approval. macOS checks recording/accessibility; Windows supports only the normal non-elevated desktop, not UAC, lock or login.',capability:'Local hosting capability',helperMissing:'Local helper unavailable; you can still view another shared computer. Install the complete precompiled package.',roleTip:'Stop before exchanging roles. No reinstall is needed; reverse control requires fresh approval on the other computer.'});
    Object.assign(dictionaries.zh,{
      streamTip:'被控端先在 DSH Remote 设置的「第三方插件授权」中允许 dsh-desktop-link 的 desktopV1 数据流，再点击「等待 Remote 连接」。控制端在 Remote 里连接该电脑后，点击「复用 Remote 连接」。',
      listen:'等待 Remote 连接',cancelListen:'取消等待',listening:'等待对方连接，尚未共享屏幕',streamMissing:'未注册桌面数据流，请检查两端的 DSH Remote 和 Desktop Link 版本。',legacy:'兼容模式 · 端口转发',preview:'通过 58901 连接',pairWait:'等待双方核对并信任指纹',pairDone:'桌面加密通道已就绪',disconnect:'断开桌面连接',incoming:'已接入 Remote 数据流',noTarget:'本机尚未选中 Remote 目标',invalidFrame:'无法显示远端画面，已停止会话。'
    });
    Object.assign(dictionaries.en,{
      streamTip:'On the host, allow desktopV1 for dsh-desktop-link in Remote settings → Third-party plugin access, then click Wait for Remote. On the viewer, connect to that host in Remote and reuse the connection.',
      listen:'Wait for Remote',cancelListen:'Cancel waiting',listening:'Waiting for a peer. No screen is shared.',streamMissing:'Desktop stream unavailable. Check Remote and Desktop Link versions on both devices.',legacy:'Compatibility · port forwarding',preview:'Connect via 58901',pairWait:'Waiting for both devices to verify and trust fingerprints',pairDone:'Encrypted desktop channels ready',disconnect:'Disconnect desktop',incoming:'Incoming Remote stream connected',noTarget:'No Remote target selected here',invalidFrame:'Cannot display remote frame. Session stopped.'
    });
    function Icon(){return h('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none','aria-hidden':true},h('rect',{x:3,y:4,width:18,height:12,rx:2,stroke:'currentColor',strokeWidth:1.7}),h('path',{d:'M8 21h8M12 16v5',stroke:'currentColor',strokeWidth:1.7}));}
    return {inject:['connection','slots','locale'],apply(ctx){
      const t=ctx.locale.bind(NS);
      ctx.effect(()=>ctx.locale.register(NS,dictionaries),'desktop-link: locale');
      const api=async(endpoint,payload={})=>{
        const result=await ctx.connection.rpc.call('/desktop-link-v1',endpoint,payload);
        if(!result.ok)throw new Error(result.error?.message||t('error'));
        return result.value;
      };
      async function fingerprint(publicKey){
        const padded=publicKey.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(publicKey.length/4)*4,'=');
        const bytes=Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
        const hash=await crypto.subtle.digest('SHA-256',bytes);
        return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
      }
      function Panel(){
        const [state,setState]=React.useState(null),[error,setError]=React.useState(''),[busy,setBusy]=React.useState(false),[message,setMessage]=React.useState('');
        const [sources,setSources]=React.useState([]),[sourceId,setSourceId]=React.useState(''),[pins,setPins]=React.useState({}),[image,setImage]=React.useState(null);
        const current=React.useRef(null),imageRef=React.useRef(null),keys=React.useRef(new Set()),moveAt=React.useRef(0),inputChain=React.useRef(Promise.resolve()),pendingInput=React.useRef(0),inputEpoch=React.useRef(0),approvalInFlight=React.useRef(false),connectionInFlight=React.useRef(false),lastFrameAt=React.useRef(0),unmounted=React.useRef(false);
        const refresh=React.useCallback(async()=>{const value=await api('status');if(!unmounted.current){current.current=value;setState(value)}return value;},[]);
        React.useEffect(()=>{
          unmounted.current=false;let stopped=false,timer;
          const cancelApproval=()=>{if(approvalInFlight.current){inputEpoch.current++;void api('stop').catch(()=>{});}};
          const visibility=()=>{if(document.hidden){cancelApproval();if(current.current?.stream?.listening)void api('stream.disable').catch(()=>{});}};
          window.addEventListener('pagehide',cancelApproval);document.addEventListener('visibilitychange',visibility);
          const poll=async()=>{try{await refresh()}catch(e){if(!stopped)setError(e.message)}finally{if(!stopped)timer=setTimeout(poll,1000)}};void poll();
          return()=>{stopped=true;inputEpoch.current++;unmounted.current=true;clearTimeout(timer);window.removeEventListener('pagehide',cancelApproval);document.removeEventListener('visibilitychange',visibility);const s=current.current;if(s?.stream?.listening||s?.connectionKind==='incoming-stream'||s?.connectionKind==='remote-stream')void api('disconnect').catch(()=>{});else if(s?.hosting||s?.viewing||s?.requesting||s?.approving||s?.transitioning||approvalInFlight.current||connectionInFlight.current)void api('stop').catch(()=>{});};
        },[refresh]);
        React.useEffect(()=>{let alive=true;(async()=>{const next={};for(const d of [state?.identity,...(state?.devices||[])].filter(Boolean))next[d.id]=await fingerprint(d.publicKey);if(alive)setPins(next)})().catch(()=>{});return()=>{alive=false};},[state?.identity?.publicKey,JSON.stringify(state?.devices||[])]);
        React.useEffect(()=>{
          const sessions=[state?.hosting,state?.viewing].filter(Boolean);if(!sessions.length&&!state?.approving&&!state?.requesting)return;
          let alive=true,timer;
          const beat=async()=>{try{for(const s of sessions)await api('heartbeat',{sessionId:s.sessionId})}catch(e){if(alive){setError(e.message);void api('stop').catch(()=>{})}}finally{if(alive)timer=setTimeout(beat,1000)}};void beat();
          const leave=()=>{inputEpoch.current++;keys.current.clear();void api('stop').catch(()=>{})};
          const hidden=()=>{if(document.hidden)leave()};
          const blur=()=>{if(current.current?.viewing)leave();};
          window.addEventListener('blur',blur);window.addEventListener('pagehide',leave);document.addEventListener('visibilitychange',hidden);
          return()=>{alive=false;clearTimeout(timer);window.removeEventListener('blur',blur);window.removeEventListener('pagehide',leave);document.removeEventListener('visibilitychange',hidden);};
        },[state?.hosting?.sessionId,state?.viewing?.sessionId,state?.approving,state?.requesting?.peerId]);
        React.useEffect(()=>{
          const viewing=state?.viewing;if(!viewing){setImage(null);lastFrameAt.current=0;return}
          lastFrameAt.current=Date.now();
          let alive=true,timer,objectUrl,lastSequence=-1;const abort=new AbortController();
          const frame=async()=>{try{
            // browserPeer-only RPC works on HTTP and Desktop IPC, never Agent API Peers.
            const result=await ctx.connection.rpc.call('/desktop-link-v1','frame',{sessionId:viewing.sessionId,sequence:lastSequence},abort.signal);
            if(!result.ok)throw new Error(result.error.message);
            const value=result.value;
            if(value&&value.sequence!==lastSequence){const bytes=Uint8Array.from(atob(value.base64),c=>c.charCodeAt(0));if(value.mime!=='image/jpeg'||bytes.length>2*1024*1024)throw new Error('Invalid desktop frame');const next=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));if(alive){if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=next;lastSequence=value.sequence;lastFrameAt.current=Date.now();setImage(next)}else URL.revokeObjectURL(next)}
            if(alive&&Date.now()-lastFrameAt.current>5000){setError(t('frameStale'));inputEpoch.current++;void api('stop').catch(()=>{});alive=false;}
          }catch(e){if(alive&&e.name!=='AbortError'){setError(e.message);inputEpoch.current++;void api('stop').catch(()=>{});alive=false;}}finally{if(alive)timer=setTimeout(frame,125)}};void frame();
          return()=>{alive=false;abort.abort();clearTimeout(timer);if(objectUrl)URL.revokeObjectURL(objectUrl);};
        },[state?.viewing?.sessionId]);
        const action=async(endpoint,payload={},success='')=>{if(['remote.connect','remote.preview','stream.enable','endpoint.enable','connect'].includes(endpoint))connectionInFlight.current=true;if(endpoint==='approve')approvalInFlight.current=true;setBusy(true);setError('');setMessage('');try{const result=await api(endpoint,payload);if(unmounted.current){if(connectionInFlight.current)void api('disconnect').catch(()=>{});return result;}if(result?.version){current.current=result;setState(result)}else await refresh();if(success)setMessage(t(success));return result}catch(e){setError(e.message)}finally{if(endpoint==='approve')approvalInFlight.current=false;if(['remote.connect','remote.preview','stream.enable','endpoint.enable','connect'].includes(endpoint))connectionInFlight.current=false;setBusy(false)}};
        const button=(label,onClick,disabled=false,danger=false)=>h('button',{type:'button',onClick,disabled:(label!=='stop'&&busy)||disabled,className:'ddl-button'+(danger?' ddl-danger':'')},t(label));
        const stopNow=()=>{inputEpoch.current++;keys.current.clear();return action('stop');};
        const sendInput=event=>{
          const s=current.current?.viewing;if(!s||s.mode!=='control')return;if(Date.now()-lastFrameAt.current>2000){void stopNow();return;}
          if(pendingInput.current>=32){setError(t('inputOverflow'));void stopNow();return;}
          const epoch=inputEpoch.current;pendingInput.current++;
          inputChain.current=inputChain.current.then(()=>{if(inputEpoch.current!==epoch||current.current?.viewing?.sessionId!==s.sessionId)return;return api('input',{sessionId:s.sessionId,event});}).catch(e=>{setError(e.message);inputEpoch.current++;void api('stop').catch(()=>{});}).finally(()=>{pendingInput.current--;});
        };
        const position=e=>{const r=imageRef.current.getBoundingClientRect();return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))}};
        const pointerDown=e=>{if(state?.viewing?.mode!=='control'||![0,2].includes(e.button))return;e.preventDefault();imageRef.current.focus();imageRef.current.setPointerCapture(e.pointerId);sendInput({type:'button',button:e.button===2?'right':'left',down:true,...position(e)})};
        const pointerUp=e=>{if(state?.viewing?.mode!=='control'||![0,2].includes(e.button))return;e.preventDefault();sendInput({type:'button',button:e.button===2?'right':'left',down:false,...position(e)});if(imageRef.current.hasPointerCapture(e.pointerId))imageRef.current.releasePointerCapture(e.pointerId)};
        const supportedKey=code=>/^Key[A-Z]$|^Digit[0-9]$|^F([1-9]|1[0-2])$/.test(code)||['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Tab','Space','Backspace','Delete','Home','End','PageUp','PageDown','Insert','CapsLock','ShiftLeft','ShiftRight','ControlLeft','ControlRight','AltLeft','AltRight','MetaLeft','MetaRight','Minus','Equal','BracketLeft','BracketRight','Backslash','Semicolon','Quote','Backquote','Comma','Period','Slash'].includes(code);
        const keyDown=e=>{if(e.code==='Escape'){e.preventDefault();void stopNow();return}if(state?.viewing?.mode!=='control'||!supportedKey(e.code))return;e.preventDefault();e.stopPropagation();if(e.repeat)return;keys.current.add(e.code);sendInput({type:'key',code:e.code,down:true})};
        const keyUp=e=>{if(!keys.current.has(e.code))return;e.preventDefault();e.stopPropagation();keys.current.delete(e.code);sendInput({type:'key',code:e.code,down:false})};
        const streamLink=['incoming-stream','remote-stream'].includes(state?.connectionKind)&&state?.connected;
        const waiting=state?.stream?.listening;
        const remoteLabel=state?.remote?.connected?[t('remoteReady'),state.remote.targetName||state.remote.targetId,state.remote.transport].filter(Boolean).join(' · '):t('noTarget');
        const locked=!!(state?.transitioning||state?.hosting||state?.viewing||state?.approving||state?.requesting);
        return h('section',{className:'ddl-panel'},h('style',null,`
          .ddl-panel{height:100%;overflow:auto;padding:28px;box-sizing:border-box;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);font:inherit}
          .ddl-panel h1{font-size:24px;margin:0 0 8px}.ddl-panel h2{font-size:16px;margin:0 0 12px}.ddl-muted{color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.6}
          .ddl-card{border:1px solid var(--dsw-alias-border-l4);border-radius:12px;padding:18px;margin-top:18px;background:var(--dsw-alias-bg-layer-2)}
          .ddl-row{display:flex;align-items:center;flex-wrap:wrap;gap:10px}.ddl-between{justify-content:space-between}.ddl-button{font:inherit;font-size:13px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-3);border:1px solid var(--dsw-alias-border-l4);border-radius:8px;padding:8px 12px;cursor:pointer}.ddl-button:disabled{opacity:.5;cursor:default}.ddl-danger{font-weight:600;color:var(--dsw-alias-state-error-primary)}
          .ddl-button:focus-visible,.ddl-input:focus-visible,.ddl-image:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
          .ddl-label{display:block;font-size:13px;margin:12px 0 6px}.ddl-input{box-sizing:border-box;width:100%;font:inherit;font-size:13px;padding:9px 11px;border:1px solid var(--dsw-alias-border-l4);border-radius:8px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}
          .ddl-fingerprint{font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;user-select:text;line-height:1.6}.ddl-device{padding:14px 0;border-top:1px solid var(--dsw-alias-border-l4)}.ddl-device:first-of-type{border-top:0}.ddl-device strong{font-size:14px}.ddl-device .ddl-row{margin-top:10px}
          .ddl-message{margin:12px 0;white-space:pre-wrap;font-size:13px}.ddl-error{color:var(--dsw-alias-state-error-primary)}.ddl-image{display:block;max-width:100%;max-height:65vh;width:auto;height:auto;touch-action:none;cursor:crosshair;margin:12px auto 0}.ddl-frame{min-height:180px;border:1px solid var(--dsw-alias-border-l4);border-radius:8px;overflow:hidden}.ddl-active{border:2px solid var(--dsw-alias-state-business-primary)}
          @media(max-width:768px){.ddl-panel{padding:16px}.ddl-card{padding:14px}}
        `),h('div',{className:'ddl-row ddl-between'},h('div',null,h('h1',null,t('title')),h('div',{className:'ddl-muted'},t('subtitle')+(state?.version?' · '+state.version:''))),h('span',{className:'ddl-muted'},t(state?.connected?'online':'offline'))),
        h('p',{className:'ddl-muted'},t('notice')),h('p',{className:'ddl-muted'},t('roleTip')),
         h('div',{role:'status',className:'ddl-muted'},t('capability')+' · '+(state?.native?.canHost?state.native.minimumOS:t('helperMissing'))+(state?.native?.reason?' · '+state.native.reason:'')),
        (error||state?.error)&&h('div',{role:'alert',className:'ddl-message ddl-error'},error||state.error),message&&h('div',{role:'status',className:'ddl-message'},message),busy&&h('div',{role:'status',className:'ddl-muted'},t('busy')),
        h('div',{className:'ddl-card'},h('h2',null,t('setup')),
          h('p',{className:'ddl-muted'},t('streamTip')),
          h('div',{className:'ddl-row ddl-between'},
            h('strong',null,state?.connectionKind==='incoming-stream'&&state?.connected?t('incoming'):remoteLabel),
            state?.connected?button('disconnect',()=>action('disconnect'),false,true):
             waiting?button('cancelListen',()=>action('stream.disable')):
             h(React.Fragment,null,button('reuseRemote',()=>action('remote.connect'),!state?.remote?.connected||!state.remote.stream||locked||!!state.endpoint.enabled),
             button('listen',()=>action('stream.enable'),!state?.stream?.available||locked||!!state.endpoint.enabled))),
          waiting&&h('p',{role:'status'},t('listening')),
          streamLink&&h('p',{role:'status'},t(state.stream.ready?'pairDone':'pairWait')),
          state&&!state.stream?.available&&h('p',{className:'ddl-muted'},t('streamMissing')),
          !waiting&&!streamLink&&h('details',{style:{marginTop:16}},
            h('summary',{style:{cursor:'pointer'}},t('legacy')),h('p',{className:'ddl-muted'},t('endpointTip')),
            h('div',{className:'ddl-row'},h('span',{className:'ddl-muted'},t(state?.endpoint?.enabled?'endpointOn':'endpointOff')),
              state?.endpoint?.enabled?button('disableEndpoint',()=>action('endpoint.disable')):button('enableEndpoint',()=>action('endpoint.enable'),!state?.native?.canHost||locked||!!state?.connected),
              state?.endpoint?.enabled&&!state.connected&&button('reconnectEndpoint',()=>action('connect'),locked),
              button('preview',()=>action('remote.preview'),!state?.remote?.connected||!!state?.endpoint?.enabled||locked||!!state?.connected))),
          state?.identity&&h('div',{style:{marginTop:14}},h('div',{className:'ddl-label'},t('identity')),h('div',{className:'ddl-fingerprint'},pins[state.identity.id]||state.identity.publicKey),button('copy',()=>navigator.clipboard.writeText(pins[state.identity.id]||state.identity.publicKey).catch(e=>setError(e.message))))),
        (state?.hosting||state?.viewing||state?.requesting||state?.approving||state?.transitioning)&&h('div',{className:'ddl-card ddl-active'},h('div',{className:'ddl-row ddl-between'},h('strong',null,t(state?.hosting?'sharing':state?.viewing?'watching':state?.approving?'approval':'waiting')),button('stop',()=>stopNow(),false,true)),state?.hosting&&h('p',{className:'ddl-muted'},state.hosting.source.name+' · '+t(state.hosting.mode==='control'?'modeControl':'modeView')),state?.viewing&&h(React.Fragment,null,h('p',{className:'ddl-muted'},t('viewerTip')),Date.now()-(state.frame?.at||lastFrameAt.current)>2000&&h('p',{role:'alert',className:'ddl-message ddl-error'},t('frameStale')),h('div',{className:'ddl-frame'},image?h('img',{ref:imageRef,src:image,className:'ddl-image',alt:t('session'),tabIndex:0,draggable:false,onError:()=>{void stopNow().then(()=>setError(t('invalidFrame')))},onContextMenu:e=>e.preventDefault(),onPointerDown:pointerDown,onPointerUp:pointerUp,onPointerCancel:()=>{void stopNow()},onPointerMove:e=>{if(Date.now()-moveAt.current<40)return;moveAt.current=Date.now();sendInput({type:'move',...position(e)})},onWheel:e=>{if(state.viewing.mode!=='control')return;e.preventDefault();sendInput({type:'scroll',dx:Math.max(-10000,Math.min(10000,e.deltaX)),dy:Math.max(-10000,Math.min(10000,e.deltaY)),...position(e)})},onKeyDown:keyDown,onKeyUp:keyUp,onBlur:()=>{for(const code of keys.current)sendInput({type:'key',code,down:false});keys.current.clear()}}):h('p',{className:'ddl-muted',style:{padding:20}},t('waitingFrame'))))),
        h('div',{className:'ddl-card'},h('h2',null,t('devices')),!state?.devices?.length&&h('p',{className:'ddl-muted'},t('noDevices')),...(state?.devices||[]).map(d=>h('div',{className:'ddl-device',key:d.id},h('div',{className:'ddl-row ddl-between'},h('strong',null,d.name),h('span',{className:'ddl-muted'},t(d.trusted?'trusted':'notTrusted'))),h('div',{className:'ddl-fingerprint'},pins[d.id]||d.publicKey),h('div',{className:'ddl-row'},d.trusted?h(React.Fragment,null,button('view',()=>action('request',{peerId:d.id,mode:'view'}),locked||(streamLink&&!state.stream.ready)),button('control',()=>action('request',{peerId:d.id,mode:'control'}),locked||(streamLink&&!state.stream.ready)),button('untrust',()=>action('untrust',{peerId:d.id}))):h(React.Fragment,null,(state.trusted||[]).some(old=>old.id===d.id)&&button('untrust',()=>action('untrust',{peerId:d.id})),button('trust',()=>{if(window.confirm(t('confirmTrust')+'\n\n'+d.name+'\n'+(pins[d.id]||d.publicKey)))void action('trust',{peerId:d.id,publicKey:d.publicKey},'trustSaved')})))))),
        (state?.trusted||[]).filter(old=>!(state.devices||[]).some(d=>d.id===old.id)).map(old=>h('div',{className:'ddl-card',key:'offline-'+old.id},h('strong',null,old.name),h('div',{className:'ddl-fingerprint'},old.publicKey),button('untrust',()=>action('untrust',{peerId:old.id})))),
        state?.pending?.length>0&&h('div',{className:'ddl-card'},h('h2',null,t('requests')),h('p',{className:'ddl-muted'},t('permission')),button('loadSources',async()=>{setBusy(true);try{const s=await api('sources');setSources(s);setSourceId(s[0]?.id||'')}catch(e){setError(e.message)}finally{setBusy(false)}}),h('label',{className:'ddl-label',htmlFor:'ddl-source'},t('select')),h('select',{id:'ddl-source',className:'ddl-input',value:sourceId,onChange:e=>setSourceId(e.target.value)},h('option',{value:''},t('select')),...sources.map(s=>h('option',{key:s.id,value:s.id},s.name+' · '+s.width+'×'+s.height))),...state.pending.map(p=>h('div',{className:'ddl-device',key:p.requestId},h('strong',null,state.trusted.find(d=>d.id===p.peerId)?.name||p.peerId),h('p',{className:'ddl-muted'},t(p.mode==='control'?'modeControl':'modeView')),h('div',{className:'ddl-row'},button('allowView',()=>action('approve',{requestId:p.requestId,sourceId,mode:'view'}),!sourceId),p.mode==='control'&&button('allowControl',()=>action('approve',{requestId:p.requestId,sourceId,mode:'control'}),!sourceId),button('deny',()=>action('deny',{requestId:p.requestId})))))));
      }
      ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:'desktop-link',locale:NS},Panel));
      ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:'desktop-link',order:30,label:()=>t('title'),locale:NS},Icon));
    }};
  }
});
