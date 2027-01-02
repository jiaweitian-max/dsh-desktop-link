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
      setup:'1 · 选择 Remote 设备',streamTip:'点击在线电脑旁的「连接桌面」。已有连接会直接复用，当前工作区保持不变。',
      hostTip:'接收协助时，请先在 Remote → 第三方插件授权中允许 dsh-desktop-link 的 desktopV1 数据流。',
      reloadHosts:'刷新设备',loadingHosts:'正在读取设备…',emptyHosts:'没有可用设备。请确认对端已登录 DSH Remote，并允许控制本机。',
      noDiscovery:'请启用 DSH Remote 0.6.13 并登录后查看设备。',dial:'连接桌面',dialing:'正在连接…',hostOnline:'在线',hostOffline:'离线',
      unsupported:'此设备的 Remote 不支持插件数据流。',legacyActive:'请先关闭兼容模式的本机端点。',desktopTarget:'已连接桌面通道',
      noDevices:'建立连接后，在这里核对双方的桌面指纹并申请只看或控制。',
      listen:'等待 Remote 连接',cancelListen:'取消等待',listening:'等待对方连接，尚未共享屏幕',streamMissing:'未注册桌面数据流，请检查两端的 DSH Remote 和 Desktop Link 版本。',legacy:'兼容模式 · 端口转发',preview:'通过 58901 连接',pairWait:'等待双方核对并信任指纹',pairDone:'桌面加密通道已就绪',disconnect:'断开桌面连接',incoming:'已接入 Remote 数据流',noTarget:'本机尚未选中 Remote 目标',invalidFrame:'无法显示远端画面，已停止会话。'
    });
    Object.assign(dictionaries.en,{
      setup:'1 · Choose a Remote device',streamTip:'Connect to an online device. Existing connections are reused without changing your workspace.',
      hostTip:'To receive assistance, first allow desktopV1 for dsh-desktop-link in Remote → Third-party plugin access.',
      reloadHosts:'Refresh devices',loadingHosts:'Loading devices…',emptyHosts:'No devices found. Check that the other computer is signed in to Remote and allows incoming connections.',
      noDiscovery:'Enable DSH Remote 0.6.13 and sign in to list devices.',dial:'Connect desktop',dialing:'Connecting…',hostOnline:'Online',hostOffline:'Offline',
      unsupported:'The current Remote host does not support plugin streams.',legacyActive:'Disable the local compatibility endpoint first.',desktopTarget:'Desktop channel connected',
      noDevices:'After connecting, verify both fingerprints here, then request viewing or control.',
      listen:'Wait for Remote',cancelListen:'Cancel waiting',listening:'Waiting for a peer. No screen is shared.',streamMissing:'Desktop stream unavailable. Check Remote and Desktop Link versions on both devices.',legacy:'Compatibility · port forwarding',preview:'Connect via 58901',pairWait:'Waiting for both devices to verify and trust fingerprints',pairDone:'Encrypted desktop channels ready',disconnect:'Disconnect desktop',incoming:'Incoming Remote stream connected',noTarget:'No Remote target selected here',invalidFrame:'Cannot display remote frame. Session stopped.'
    });
    Object.assign(dictionaries.zh,{
      subtitle:'Desktop Link · 复用 DSH Remote · macOS / Windows',
      notice:'首次共享可选择单次、8 小时或永久授权。永久授权在重启后仍然有效，可随时撤销。',
      permission:'选好显示器后，在本机原生窗口核对指纹和访问范围。只看不允许键鼠输入。',
      waiting:'正在请求桌面…',directView:'直连只看',directControl:'直连控制',
      macCheck:'检查 Mac 权限',macHelp:'在「系统设置 → 隐私与安全性」中允许录屏。控制还需要辅助功能权限。共享时可从菜单栏紧急停止。',recording:'录屏',accessibility:'辅助功能',allowed:'已允许',missing:'未允许',macVersion:'被控组件',macUpgrade:'请安装新版 Mac 被控组件以使用永久授权。',
      alwaysView:'永久只看',alwaysControl:'永久控制',untilRevoked:'永久 · 直到撤销',stopRevoke:'停止共享并撤销授权',
      alwaysTip:'永久授权允许对方在 DSH 重启后继续免确认连接。请仅授予你信任的设备。',upgradeNative:'当前原生组件不支持永久授权，请升级后重试。',
      rememberView:'允许 8 小时只看',rememberControl:'允许 8 小时控制',
      directOn:'已允许免确认直连',expires:'到期',revoke:'撤销直连并断开',onceOnly:'当前原生组件仅支持逐次确认。',
      directTip:'已配对的设备可直接选择只看或控制。授权范围内无需再次确认，首次连接请先核对指纹。',
      directScope:'仅限这台设备和所选显示器。授权期间允许后台重连，不使用时请撤销。'
    })
    Object.assign(dictionaries.en,{
      subtitle:'Desktop Link · DSH Remote · macOS / Windows',
      notice:'Choose one session, 8 hours or permanent access on the receiving device. Permanent access survives restarts and can be revoked at any time.',
      permission:'Verify the fingerprint, display and scope in the native window. View only does not allow input.',
      waiting:'Requesting desktop…',directView:'View directly',directControl:'Control directly',
      macCheck:'Check Mac permissions',macHelp:'Allow screen recording in System Settings → Privacy & Security. Control also needs Accessibility. Use the menu bar to stop sharing.',recording:'Screen recording',accessibility:'Accessibility',allowed:'Allowed',missing:'Not allowed',macVersion:'Host helper',macUpgrade:'Update the Mac helper to enable permanent access.',
      alwaysView:'Always allow viewing',alwaysControl:'Always allow control',untilRevoked:'Permanent · Until revoked',stopRevoke:'Stop and revoke access',
      alwaysTip:'Only grant permanent access to trusted devices. They can reconnect without asking after restarting DSH.',upgradeNative:'Update the native helper to enable permanent access.',
      rememberView:'Allow view for 8h',rememberControl:'Allow control for 8h',
      directOn:'Direct access enabled',expires:'Expires',revoke:'Revoke and disconnect',onceOnly:'This native helper only supports single sessions.',
      directTip:'Paired devices can request view or control directly. Existing grants need no further confirmation. Verify fingerprints on the first connection.',
      directScope:'Only this device and display. Background reconnection is allowed. Revoke when finished.'
    })
    function Icon(){return h('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none','aria-hidden':true},h('rect',{x:3,y:4,width:18,height:12,rx:2,stroke:'currentColor',strokeWidth:1.7}),h('path',{d:'M8 21h8M12 16v5',stroke:'currentColor',strokeWidth:1.7}));}
    Object.assign(dictionaries.zh,{viewerTip:'点击画面可启用键鼠。切走不会断开观看；按 Esc 或点「停止共享 / 观看」结束。',viewerOpening:'正在打开独立窗口…',viewerNative:'画面已在独立窗口打开。切回 DSH 不会中断观看。',viewerFallback:'未能打开独立窗口，已改在此面板显示。'})
    Object.assign(dictionaries.en,{viewerTip:'Click the picture for keyboard and mouse. Switching windows keeps viewing active. Press Esc or Stop to finish.',viewerOpening:'Opening the desktop window…',viewerNative:'The remote desktop is open in a separate window. You can return to DSH without stopping viewing.',viewerFallback:'Could not open the desktop window. Viewing continues in this panel.'})
    return {inject:['connection','slots','locale'],apply(ctx){
      const t=ctx.locale.bind(NS);
      const locale=()=>ctx.locale.getLocale?.()?.active?.startsWith('zh')?'zh':'en';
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
        const [directory,setDirectory]=React.useState({rows:[],loading:true}),[reload,setReload]=React.useState(0),[dialing,setDialing]=React.useState(null);
        const showHosts=!!state?.canDiscover&&!state.connected&&!state.stream?.listening&&!state.endpoint?.enabled;
        React.useEffect(()=>{
          if(!showHosts){setDirectory({rows:[],loading:true});return}
          let active=true,inFlight=false,timer;
          const load=async()=>{
            if(!active||document.hidden||inFlight)return;
            clearTimeout(timer);inFlight=true;
            setDirectory(old=>({...old,loading:true}));
            try{
              const rows=await api('remote.devices');
              if(active)setDirectory({rows,loading:false});
            }catch(e){if(active)setDirectory({rows:[],loading:false,error:e.message})}
            finally{inFlight=false;if(active)timer=setTimeout(load,30000)}
          };
          void load();
          document.addEventListener('visibilitychange',load);
          return()=>{active=false;clearTimeout(timer);document.removeEventListener('visibilitychange',load)};
        },[showHosts,reload]);
        const [sources,setSources]=React.useState([]),[sourceId,setSourceId]=React.useState(''),[pins,setPins]=React.useState({}),[image,setImage]=React.useState(null);
        const [macStatus,setMacStatus]=React.useState(null);
        const current=React.useRef(null),imageRef=React.useRef(null),keys=React.useRef(new Set()),moveAt=React.useRef(0),inputChain=React.useRef(Promise.resolve()),pendingInput=React.useRef(0),inputEpoch=React.useRef(0),approvalInFlight=React.useRef(false),connectionInFlight=React.useRef(false),lastFrameAt=React.useRef(0),unmounted=React.useRef(false);
        const windowRequest=React.useRef(false);
        const refresh=React.useCallback(async()=>{const value=await api('status');if(!unmounted.current){current.current=value;setState(value)}return value;},[]);
        const releaseInput=()=>{
          const s=current.current?.viewing;if(!s||s.mode!=='control'||['native','opening'].includes(current.current?.presentation))return;
          inputEpoch.current++;keys.current.clear();
          // The release follows any already in-flight input, not just queued events.
          inputChain.current=inputChain.current.then(()=>api('input.release',{sessionId:s.sessionId})).catch(()=>{});
        };
        React.useEffect(()=>{
          unmounted.current=false;let stopped=false,timer;
          const cancelApproval=()=>{if(approvalInFlight.current){inputEpoch.current++;void api('stop').catch(()=>{});}};
          const visibility=()=>{if(document.hidden){cancelApproval();if(current.current?.stream?.listening)void api('stream.disable').catch(()=>{});}};
          window.addEventListener('pagehide',cancelApproval);document.addEventListener('visibilitychange',visibility);
          const poll=async()=>{try{await refresh()}catch(e){if(!stopped)setError(e.message)}finally{if(!stopped)timer=setTimeout(poll,1000)}};void poll();
          return()=>{stopped=true;inputEpoch.current++;unmounted.current=true;clearTimeout(timer);window.removeEventListener('pagehide',cancelApproval);document.removeEventListener('visibilitychange',visibility);const s=current.current;if(['native','opening'].includes(s?.presentation)||s?.requesting?.native||windowRequest.current)return;if(s?.hosting?.direct&&!approvalInFlight.current)return;if(s?.stream?.listening||s?.connectionKind==='incoming-stream'||s?.connectionKind==='remote-stream')void api('disconnect').catch(()=>{});else if(s?.hosting||s?.viewing||s?.requesting||s?.approving||s?.transitioning||approvalInFlight.current||connectionInFlight.current)void api('stop').catch(()=>{});};
        },[refresh]);
        React.useEffect(()=>{let alive=true;(async()=>{const next={};for(const d of [state?.identity,...(state?.devices||[])].filter(Boolean))next[d.id]=await fingerprint(d.publicKey);if(alive)setPins(next)})().catch(()=>{});return()=>{alive=false};},[state?.identity?.publicKey,JSON.stringify(state?.devices||[])]);
        React.useEffect(()=>{
          if(state?.hosting?.direct)return;
          if(['native','opening'].includes(state?.presentation)||state?.requesting?.native)return;
          const sessions=[state?.hosting,state?.viewing].filter(Boolean);if(!sessions.length&&!state?.approving&&!state?.requesting)return;
          let alive=true,timer;
          const beat=async()=>{try{for(const s of sessions)await api('heartbeat',{sessionId:s.sessionId})}catch(e){if(alive){setError(e.message);void api('stop').catch(()=>{})}}finally{if(alive)timer=setTimeout(beat,1000)}};void beat();
          const leave=()=>{const s=current.current;if(windowRequest.current||s?.requesting?.native||['native','opening'].includes(s?.presentation))return;inputEpoch.current++;keys.current.clear();void api('stop').catch(()=>{})};
          const blur=()=>releaseInput();
          const hidden=()=>{if(document.hidden){if(current.current?.viewing)releaseInput();else leave()}};
          window.addEventListener('blur',blur);window.addEventListener('pagehide',leave);document.addEventListener('visibilitychange',hidden);
          return()=>{alive=false;clearTimeout(timer);window.removeEventListener('blur',blur);window.removeEventListener('pagehide',leave);document.removeEventListener('visibilitychange',hidden);};
        },[state?.hosting?.sessionId,state?.viewing?.sessionId,state?.approving,state?.requesting?.peerId,state?.requesting?.native,state?.presentation]);
        React.useEffect(()=>{
          const viewing=state?.viewing;if(!viewing||['native','opening'].includes(state?.presentation)){setImage(null);lastFrameAt.current=0;return}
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
        },[state?.viewing?.sessionId,state?.presentation]);
        const action=async(endpoint,payload={},success='')=>{const nativeRequest=window.location?.protocol==='dsh-app:'&&(endpoint==='request'||endpoint==='remote.connect'&&payload.mode);if(nativeRequest)windowRequest.current=true;if(['remote.connect','remote.preview','stream.enable','endpoint.enable','connect'].includes(endpoint))connectionInFlight.current=true;if(endpoint==='approve')approvalInFlight.current=true;setBusy(true);setError('');setMessage('');try{const result=await api(endpoint,payload);if(unmounted.current){if(connectionInFlight.current&&!nativeRequest)void api('disconnect').catch(()=>{});return result;}if(result?.version){current.current=result;setState(result)}else await refresh();if(success)setMessage(t(success));return result}catch(e){setError(e.message)}finally{if(nativeRequest)windowRequest.current=false;if(endpoint==='approve')approvalInFlight.current=false;if(['remote.connect','remote.preview','stream.enable','endpoint.enable','connect'].includes(endpoint))connectionInFlight.current=false;setBusy(false)}};
        const button=(label,onClick,disabled=false,danger=false)=>h('button',{type:'button',onClick,disabled:(!['stop','stopRevoke','revoke'].includes(label)&&busy)||disabled,className:'ddl-button'+(danger?' ddl-danger':'')},t(label));
        const stopNow=()=>{inputEpoch.current++;keys.current.clear();return action('stop');};
        const sendInput=event=>{
          const s=current.current?.viewing;if(!s||s.mode!=='control'||!document.hasFocus()||document.activeElement!==imageRef.current)return;if(Date.now()-lastFrameAt.current>2000){void stopNow();return;}
          if(pendingInput.current>=32){setError(t('inputOverflow'));void stopNow();return;}
          const epoch=inputEpoch.current;pendingInput.current++;
          inputChain.current=inputChain.current.then(()=>{if(inputEpoch.current!==epoch||current.current?.viewing?.sessionId!==s.sessionId||!document.hasFocus()||document.activeElement!==imageRef.current)return;return api('input',{sessionId:s.sessionId,event});}).catch(e=>{setError(e.message);inputEpoch.current++;void api('stop').catch(()=>{});}).finally(()=>{pendingInput.current--;});
        };
        const position=e=>{const r=imageRef.current.getBoundingClientRect();return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))}};
        const pointerDown=e=>{if(state?.viewing?.mode!=='control'||![0,2].includes(e.button))return;e.preventDefault();imageRef.current.focus();imageRef.current.setPointerCapture(e.pointerId);sendInput({type:'button',button:e.button===2?'right':'left',down:true,...position(e)})};
        const pointerUp=e=>{if(state?.viewing?.mode!=='control'||![0,2].includes(e.button))return;e.preventDefault();sendInput({type:'button',button:e.button===2?'right':'left',down:false,...position(e)});if(imageRef.current.hasPointerCapture(e.pointerId))imageRef.current.releasePointerCapture(e.pointerId)};
        const supportedKey=code=>/^Key[A-Z]$|^Digit[0-9]$|^F([1-9]|1[0-2])$/.test(code)||['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Tab','Space','Backspace','Delete','Home','End','PageUp','PageDown','Insert','CapsLock','ShiftLeft','ShiftRight','ControlLeft','ControlRight','AltLeft','AltRight','MetaLeft','MetaRight','Minus','Equal','BracketLeft','BracketRight','Backslash','Semicolon','Quote','Backquote','Comma','Period','Slash'].includes(code);
        const keyDown=e=>{if(e.code==='Escape'){e.preventDefault();void stopNow();return}if(state?.viewing?.mode!=='control'||!supportedKey(e.code))return;e.preventDefault();e.stopPropagation();if(e.repeat)return;keys.current.add(e.code);sendInput({type:'key',code:e.code,down:true})};
        const keyUp=e=>{if(!keys.current.has(e.code))return;e.preventDefault();e.stopPropagation();keys.current.delete(e.code);sendInput({type:'key',code:e.code,down:false})};
        const streamLink=['incoming-stream','remote-stream'].includes(state?.connectionKind)&&state?.connected;
        const waiting=state?.stream?.listening;
        const locked=!!(state?.transitioning||state?.hosting||state?.viewing||state?.approving||state?.requesting);
        const foreground=state?.remote?.connected?state.remote:null;
        const hosts=directory.rows.filter(d=>d.deviceId!==foreground?.targetId);
        const dial=async (deviceId,mode)=>{
          setDialing(deviceId);
          try{await action('remote.connect',{deviceId,...(mode?{mode,locale:locale()}:{})})}finally{setDialing(null)}
        };
        const renderHost=(d,reuse=false)=>{
          const name=d.name||d.deviceId;
          const platform=({darwin:'macOS',win32:'Windows',linux:'Linux'})[d.platform]||d.platform;
          const subtitle=reuse?[t('remoteReady'),d.transport]:[platform,d.online?t('hostOnline'):t('hostOffline')];
          return h('div',{className:'ddl-row ddl-between ddl-host',key:d.deviceId},
            h('div',{className:'ddl-row'},h('span',{'aria-hidden':true,className:'ddl-dot'+(d.online?' ddl-on':'')}),
              h('div',null,h('strong',{dir:'auto'},name),h('div',{className:'ddl-muted'},subtitle.filter(Boolean).join(' · ')))),
            reuse&&!d.stream?h('span',{className:'ddl-muted'},t('unsupported')):
            d.online&&h('div',{className:'ddl-row'},
              button(dialing&&dialing===d.deviceId?'dialing':reuse?'reuseRemote':'dial',()=>dial(d.deviceId),locked),
              !!state?.trusted?.length&&button('directView',()=>dial(d.deviceId,'view'),locked),
              !!state?.trusted?.length&&button('directControl',()=>dial(d.deviceId,'control'),locked)));
        };
        return h('section',{className:'ddl-panel'},h('style',null,`
          .ddl-panel{height:100%;overflow:auto;padding:28px;box-sizing:border-box;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);font:inherit}
          .ddl-panel h1{font-size:24px;margin:0 0 8px}.ddl-panel h2{font-size:16px;margin:0 0 12px}.ddl-muted{color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.6}
          .ddl-card{border:1px solid var(--dsw-alias-border-l4);border-radius:12px;padding:18px;margin-top:18px;background:var(--dsw-alias-bg-layer-2)}
          .ddl-row{display:flex;align-items:center;flex-wrap:wrap;gap:10px}.ddl-between{justify-content:space-between}.ddl-button{font:inherit;font-size:13px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-3);border:1px solid var(--dsw-alias-border-l4);border-radius:8px;padding:8px 12px;cursor:pointer}.ddl-button:disabled{opacity:.5;cursor:default}.ddl-danger{font-weight:600;color:var(--dsw-alias-state-error-primary)}
          .ddl-button:focus-visible,.ddl-input:focus-visible,.ddl-image:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
          .ddl-label{display:block;font-size:13px;margin:12px 0 6px}.ddl-input{box-sizing:border-box;width:100%;font:inherit;font-size:13px;padding:9px 11px;border:1px solid var(--dsw-alias-border-l4);border-radius:8px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}
          .ddl-fingerprint{font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;user-select:text;line-height:1.6}.ddl-device{padding:14px 0;border-top:1px solid var(--dsw-alias-border-l4)}.ddl-device:first-of-type{border-top:0}.ddl-device strong{font-size:14px}.ddl-device .ddl-row{margin-top:10px}
          .ddl-message{margin:12px 0;white-space:pre-wrap;font-size:13px}.ddl-error{color:var(--dsw-alias-state-error-primary)}.ddl-image{display:block;max-width:100%;max-height:65vh;width:auto;height:auto;touch-action:none;cursor:crosshair;margin:12px auto 0}.ddl-frame{min-height:180px;border:1px solid var(--dsw-alias-border-l4);border-radius:8px;overflow:hidden}.ddl-active{border:2px solid var(--dsw-alias-state-business-primary)}
          .ddl-host{padding:12px 0;border-top:1px solid var(--dsw-alias-border-l4);overflow-wrap:anywhere}.ddl-host strong{font-size:14px}
          .ddl-dot{width:8px;height:8px;background:var(--dsw-alias-label-secondary);border-radius:50%;opacity:.5}.ddl-dot.ddl-on{opacity:1;background:#16a36a}
          .ddl-receive{padding-top:12px;border-top:1px solid var(--dsw-alias-border-l4)}.ddl-receive span{flex:1 1 240px}
          @media(max-width:768px){.ddl-panel{padding:16px}.ddl-card{padding:14px}}
        `),h('div',{className:'ddl-row ddl-between'},h('div',null,h('h1',null,t('title')),h('div',{className:'ddl-muted'},t('subtitle')+(state?.version?' · '+state.version:''))),h('span',{className:'ddl-muted'},t(state?.connected?'online':'offline'))),
        h('p',{className:'ddl-muted'},t('notice')),h('p',{className:'ddl-muted'},t('roleTip')),
         h('div',{role:'status',className:'ddl-muted'},t('capability')+' · '+(state?.native?.canHost?state.native.minimumOS:t('helperMissing'))+(state?.native?.reason?' · '+state.native.reason:'')),
        state?.platform==='darwin'&&h('div',{className:'ddl-card'},
          h('div',{className:'ddl-row ddl-between'},h('strong',null,t('macVersion')+(macStatus?.helperVersion?' · '+macStatus.helperVersion:'')),
            button('macCheck',async()=>{setBusy(true);setError('');setMacStatus(null);
              try{const result=await api('nativeStatus');setMacStatus(result.status)}catch(e){setError(e.message)}finally{setBusy(false)}
            },!state?.native?.canHost)),
          macStatus&&h('p',{role:'status'},[t('recording')+' · '+t(macStatus.screenRecording?'allowed':'missing'),t('accessibility')+' · '+t(macStatus.accessibility?'allowed':'missing')].join(' / ')),
          macStatus&&!macStatus.permanentAccess&&h('p',{role:'alert',className:'ddl-error'},t('macUpgrade')),
          h('p',{className:'ddl-muted'},t('macHelp'))),
        state?.direct&&h('div',{className:'ddl-card ddl-active',role:'status'},
          h('div',{className:'ddl-row ddl-between'},h('strong',null,t('directOn')),button('revoke',()=>action('direct.revoke'),false,true)),
          h('p',null,[state.trusted.find(d=>d.id===state.direct.peerId)?.name||state.direct.peerId,state.direct.source.name,t(state.direct.mode==='control'?'modeControl':'modeView'),state.direct.expiresAt===null?t('untilRevoked'):t('expires')+' '+new Date(state.direct.expiresAt).toLocaleString()].join(' · ')),
          h('p',{className:'ddl-muted'},t('directScope'))),
        state?.revokeFailed&&button('revoke',()=>action('direct.revoke'),false,true),
        (error||state?.error)&&h('div',{role:'alert',className:'ddl-message ddl-error'},error||state.error),message&&h('div',{role:'status',className:'ddl-message'},message),busy&&h('div',{role:'status',className:'ddl-muted'},t('busy')),
        h('div',{className:'ddl-card'},
          h('div',{className:'ddl-row ddl-between'},h('h2',null,t('setup')),
            showHosts&&button(directory.loading?'loadingHosts':'reloadHosts',()=>setReload(n=>n+1),locked||directory.loading)),
          state?.connected?h('div',{className:'ddl-row ddl-between'},
            h('strong',null,[t(state.connectionKind==='incoming-stream'?'incoming':'desktopTarget'),state.devices?.[0]?.name,state.transport].filter(Boolean).join(' · ')),
            button('disconnect',()=>action('disconnect'),false,true)):
          waiting?h('div',{className:'ddl-row ddl-between'},h('span',{role:'status'},t('listening')),button('cancelListen',()=>action('stream.disable'))):
          state?.endpoint?.enabled?h('p',{className:'ddl-muted'},t('legacyActive')):
          h(React.Fragment,null,
            h('p',{className:'ddl-muted'},t('streamTip')),!!state?.trusted?.length&&h('p',{className:'ddl-muted'},t('directTip')),
            foreground&&renderHost({...foreground,name:foreground.targetName,deviceId:foreground.targetId,online:true},true),
            showHosts&&hosts.map(d=>renderHost(d)),
            showHosts&&directory.error&&h('p',{role:'alert',className:'ddl-message ddl-error'},directory.error),
            showHosts&&!foreground&&!hosts.length&&!directory.loading&&!directory.error&&h('p',{className:'ddl-muted'},t('emptyHosts')),
            state&&!state.canDiscover&&!foreground&&h('p',{className:'ddl-muted'},t('noDiscovery')),
            h('div',{className:'ddl-row ddl-between ddl-receive'},h('span',{className:'ddl-muted'},t('hostTip')),
              button('listen',()=>action('stream.enable'),!state?.stream?.available||locked))),
          streamLink&&h('p',{role:'status'},t(state.stream.ready?'pairDone':'pairWait')),
          state&&!state.stream?.available&&h('p',{className:'ddl-muted'},t('streamMissing')),
          !waiting&&!streamLink&&h('details',{style:{marginTop:16}},
            h('summary',{style:{cursor:'pointer'}},t('legacy')),h('p',{className:'ddl-muted'},t('endpointTip')),
            h('div',{className:'ddl-row'},h('span',{className:'ddl-muted'},t(state?.endpoint?.enabled?'endpointOn':'endpointOff')),
              state?.endpoint?.enabled?button('disableEndpoint',()=>action('endpoint.disable')):button('enableEndpoint',()=>action('endpoint.enable'),!state?.native?.canHost||locked||!!state?.connected),
              state?.endpoint?.enabled&&!state.connected&&button('reconnectEndpoint',()=>action('connect'),locked),
              button('preview',()=>action('remote.preview'),!state?.remote?.connected||!!state?.endpoint?.enabled||locked||!!state?.connected))),
          state?.identity&&h('div',{style:{marginTop:14}},h('div',{className:'ddl-label'},t('identity')),h('div',{className:'ddl-fingerprint'},pins[state.identity.id]||state.identity.publicKey),button('copy',()=>navigator.clipboard.writeText(pins[state.identity.id]||state.identity.publicKey).catch(e=>setError(e.message))))),
        (state?.hosting||state?.viewing||state?.requesting||state?.approving||state?.transitioning)&&h('div',{className:'ddl-card ddl-active'},h('div',{className:'ddl-row ddl-between'},h('strong',null,t(state?.hosting?'sharing':state?.viewing?'watching':state?.approving?'approval':'waiting')),button(state?.hosting?.direct?'stopRevoke':'stop',()=>stopNow(),false,true)),state?.hosting&&h('p',{className:'ddl-muted'},state.hosting.source.name+' · '+t(state.hosting.mode==='control'?'modeControl':'modeView')),state?.viewing&&(state.presentation==='native'||state.presentation==='opening'?h('p',{role:'status',className:'ddl-muted'},t(state.presentation==='opening'?'viewerOpening':'viewerNative')):h(React.Fragment,null,state.viewerNotice&&h('p',{role:'status',className:'ddl-muted'},t('viewerFallback')),h('p',{className:'ddl-muted'},t('viewerTip')),(state.frame?.at||lastFrameAt.current)>0&&Date.now()-(state.frame?.at||lastFrameAt.current)>2000&&h('p',{role:'alert',className:'ddl-message ddl-error'},t('frameStale')),h('div',{className:'ddl-frame'},image?h('img',{ref:imageRef,src:image,className:'ddl-image',alt:t('session'),tabIndex:0,draggable:false,onError:()=>{void stopNow().then(()=>setError(t('invalidFrame')))},onContextMenu:e=>e.preventDefault(),onPointerDown:pointerDown,onPointerUp:pointerUp,onPointerCancel:releaseInput,onPointerMove:e=>{if(Date.now()-moveAt.current<40)return;moveAt.current=Date.now();sendInput({type:'move',...position(e)})},onWheel:e=>{if(state.viewing.mode!=='control')return;e.preventDefault();sendInput({type:'scroll',dx:Math.max(-10000,Math.min(10000,e.deltaX)),dy:Math.max(-10000,Math.min(10000,e.deltaY)),...position(e)})},onKeyDown:keyDown,onKeyUp:keyUp,onBlur:releaseInput}):h('p',{className:'ddl-muted',style:{padding:20}},t('waitingFrame')))))),
        h('div',{className:'ddl-card'},h('h2',null,t('devices')),!state?.devices?.length&&h('p',{className:'ddl-muted'},t('noDevices')),...(state?.devices||[]).map(d=>h('div',{className:'ddl-device',key:d.id},h('div',{className:'ddl-row ddl-between'},h('strong',null,d.name),h('span',{className:'ddl-muted'},t(d.trusted?'trusted':'notTrusted'))),h('div',{className:'ddl-fingerprint'},pins[d.id]||d.publicKey),h('div',{className:'ddl-row'},d.trusted?h(React.Fragment,null,button('view',()=>action('request',{peerId:d.id,mode:'view',locale:locale()}),locked||(streamLink&&!state.stream.ready)),button('control',()=>action('request',{peerId:d.id,mode:'control',locale:locale()}),locked||(streamLink&&!state.stream.ready)),button('untrust',()=>action('untrust',{peerId:d.id}))):h(React.Fragment,null,(state.trusted||[]).some(old=>old.id===d.id)&&button('untrust',()=>action('untrust',{peerId:d.id})),button('trust',()=>{if(window.confirm(t('confirmTrust')+'\n\n'+d.name+'\n'+(pins[d.id]||d.publicKey)))void action('trust',{peerId:d.id,publicKey:d.publicKey},'trustSaved')})))))),
        (state?.trusted||[]).filter(old=>!(state.devices||[]).some(d=>d.id===old.id)).map(old=>h('div',{className:'ddl-card',key:'offline-'+old.id},h('strong',null,old.name),h('div',{className:'ddl-fingerprint'},old.publicKey),button('untrust',()=>action('untrust',{peerId:old.id})))),
        state?.pending?.length>0&&h('div',{className:'ddl-card'},h('h2',null,t('requests')),h('p',{className:'ddl-muted'},t('permission')),button('loadSources',async()=>{setBusy(true);try{const s=await api('sources');setSources(s);setSourceId(s[0]?.id||'');await refresh()}catch(e){setError(e.message)}finally{setBusy(false)}}),h('label',{className:'ddl-label',htmlFor:'ddl-source'},t('select')),h('select',{id:'ddl-source',className:'ddl-input',value:sourceId,onChange:e=>setSourceId(e.target.value)},h('option',{value:''},t('select')),...sources.map(s=>h('option',{key:s.id,value:s.id},s.name+' · '+s.width+'×'+s.height))),...state.pending.map(p=>h('div',{className:'ddl-device',key:p.requestId},h('strong',null,state.trusted.find(d=>d.id===p.peerId)?.name||p.peerId),h('p',{className:'ddl-muted'},t(p.mode==='control'?'modeControl':'modeView')),h('div',{className:'ddl-row'},button('allowView',()=>action('approve',{requestId:p.requestId,sourceId,mode:'view'}),!sourceId),p.mode==='control'&&button('allowControl',()=>action('approve',{requestId:p.requestId,sourceId,mode:'control'}),!sourceId),button('deny',()=>action('deny',{requestId:p.requestId}))),
          state.canRemember===false&&h('p',{className:'ddl-muted'},t('onceOnly')),
          state.canRemember&&sourceId&&!state.direct&&!state.revokeFailed&&h('div',null,h('p',{className:'ddl-muted'},t('directScope')),
            h('div',{className:'ddl-row'},
              button('rememberView',()=>action('approve',{requestId:p.requestId,sourceId,mode:'view',remember:true})),
              p.mode==='control'&&button('rememberControl',()=>action('approve',{requestId:p.requestId,sourceId,mode:'control',remember:true}))),
            h('p',{className:'ddl-muted'},t(state.canAlways?'alwaysTip':'upgradeNative')),
            state.canAlways&&h('div',{className:'ddl-row'},
              button('alwaysView',()=>action('approve',{requestId:p.requestId,sourceId,mode:'view',remember:'permanent'})),
              p.mode==='control'&&button('alwaysControl',()=>action('approve',{requestId:p.requestId,sourceId,mode:'control',remember:'permanent'}))))))));
      }
      ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:'desktop-link',locale:NS},Panel));
      ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:'desktop-link',order:30,label:()=>t('title'),locale:NS},Icon));
    }};
  }
});
