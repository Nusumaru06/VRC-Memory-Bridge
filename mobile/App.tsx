import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,Alert,Animated,AppState,FlatList,KeyboardAvoidingView,Modal,PanResponder,Platform,Pressable,RefreshControl,SafeAreaView,ScrollView,StatusBar,StyleSheet,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {Session} from '@supabase/supabase-js';
import {Image as CachedImage} from 'expo-image';
import {File,Paths} from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';
import {supabase,Photo,Album} from './supabase';
import SharedAlbums from './SharedAlbums';
type GalleryRow = {kind:'month';key:string;title:string}|{kind:'photos';key:string;items:Photo[]};
const PAGE_SIZE=90;
const dateOf=(p:Photo)=>{const d=new Date(p.captured_at||p.created_at);return Number.isNaN(d.getTime())?new Date(0):d};
const monthOf=(p:Photo)=>{const d=dateOf(p);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
const monthTitle=(key:string)=>{const [y,m]=key.split('-');return `${y}年${Number(m)}月`};
const bg='#0A0E19',panel='#151C2D',line='#293248',purple='#A997FF',white='#F3F4FF',muted='#98A2B9';
function Btn({text,onPress,secondary=false,disabled=false}:{text:string,onPress:()=>void,secondary?:boolean,disabled?:boolean}){return <Pressable disabled={disabled} onPress={onPress} style={[styles.btn,secondary&&styles.btnSecondary,disabled&&{opacity:.4}]}><Text style={[styles.btnText,secondary&&{color:white}]}>{text}</Text></Pressable>}
function Label({children}:{children:React.ReactNode}){return <Text style={styles.label}>{children}</Text>}
export default function App(){
 const [session,setSession]=useState<Session|null>(null),[ready,setReady]=useState(false),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false);
 const [photos,setPhotos]=useState<Photo[]>([]),[albums,setAlbums]=useState<Album[]>([]),[albumPhotoIds,setAlbumPhotoIds]=useState<string[]>([]),[tab,setTab]=useState<'all'|'favorites'|'albums'|'shared'>('all'),[activeAlbum,setActiveAlbum]=useState<string|null>(null);
 const [thumbs,setThumbs]=useState<Record<string,string>>({}),[selected,setSelected]=useState<string[]>([]),[viewPhoto,setViewPhoto]=useState<Photo|null>(null),[albumName,setAlbumName]=useState(''),[albumModal,setAlbumModal]=useState(false),[albumTarget,setAlbumTarget]=useState<string|null>(null),[albumPickPhoto,setAlbumPickPhoto]=useState<string|null>(null);
 const [saveProgress,setSaveProgress]=useState<{done:number,total:number}|null>(null);
 const [favoritePending,setFavoritePending]=useState<string[]>([]);
 const [selectionMode,setSelectionMode]=useState(false);
 const [viewerIds,setViewerIds]=useState<string[]>([]);
 const [viewerInitialIndex,setViewerInitialIndex]=useState(0);
 const prefetchedViewerRef=useRef<Set<string>>(new Set());
 const viewerTranslateY=useRef(new Animated.Value(0)).current;
 const viewerBackdrop=useRef(new Animated.Value(1)).current;
 const viewerDismissEnabledRef=useRef(true);
 // A touch-only fallback detects the first swipe even if the native zoom ScrollView
 // intercepts the responder chain on iOS.
 const viewerTouchRef=useRef<{x:number,y:number,time:number}|null>(null);
 const viewerClosingRef=useRef(false);
 const [albumRemoving,setAlbumRemoving]=useState(false);
 const [refreshing,setRefreshing]=useState(false),[loadingMore,setLoadingMore]=useState(false),[hasMore,setHasMore]=useState(true);
 const [syncNotice,setSyncNotice]=useState<string>('');
 const fetchingRef=useRef(false),sessionRef=useRef<Session|null>(null),photosRef=useRef<Photo[]>([]),lastRefreshRef=useRef(0);
 const thumbsRef=useRef<Record<string,string>>({}),signedAtRef=useRef<Record<string,number>>({});
 const {width}=useWindowDimensions();const cell=Math.floor((width-32-8)/3);
 useEffect(()=>{sessionRef.current=session},[session]);
 useEffect(()=>{photosRef.current=photos},[photos]);
 const message=(err:any)=>Alert.alert('お知らせ',err instanceof Error?err.message:String(err));
 useEffect(()=>{supabase.auth.getSession().then(({data})=>{setSession(data.session);setReady(true)});const {data:{subscription}}=supabase.auth.onAuthStateChange((_ev,s)=>setSession(s));return()=>subscription.unsubscribe()},[]);
 // Keep the same signed URL for up to 50 minutes (URLs last 60 minutes).
 // Re-signing on each refresh forces image components to refetch unchanged photos.
 const signUrls=useCallback(async(items:Photo[])=>{
  const now=Date.now();
  const paths=[...new Set(items.map(p=>p.storage_path))].filter(path=>!thumbsRef.current[path]||now-(signedAtRef.current[path]||0)>50*60*1000);
  if(!paths.length)return;
  const signed:Record<string,string>={};
  for(let k=0;k<paths.length;k+=100){
   const {data,error}=await supabase.storage.from('photos').createSignedUrls(paths.slice(k,k+100),3600);
   if(error)throw error;
   data?.forEach(x=>{if(x.signedUrl&&x.path)signed[x.path]=x.signedUrl});
  }
  if(Object.keys(signed).length){
   thumbsRef.current={...thumbsRef.current,...signed};
   const stamped=Date.now();
   for(const path of Object.keys(signed))signedAtRef.current[path]=stamped;
   setThumbs(thumbsRef.current);
  }
 },[]);
 const load=useCallback(async(silent=false)=>{
  if(!sessionRef.current||fetchingRef.current)return;fetchingRef.current=true;
  if(!silent)setRefreshing(true);
  try{
   const [p,a]=await Promise.all([supabase.from('photos').select('*').eq('owner_id',sessionRef.current!.user.id).order('captured_at',{ascending:false,nullsFirst:false}).order('id',{ascending:false}).range(0,PAGE_SIZE-1),supabase.from('albums').select('*').order('created_at',{ascending:false})]);
   if(p.error)throw p.error;if(a.error)throw a.error;
   const fresh=(p.data||[]) as Photo[];
   if(silent){
    // Merge the newest page without losing older pages already fetched.
    const ids=new Set(fresh.map(x=>x.id));
    setPhotos(old=>[...fresh,...old.filter(x=>!ids.has(x.id))].sort((a,b)=>dateOf(b).getTime()-dateOf(a).getTime()||b.id.localeCompare(a.id)));
   }else{setPhotos(fresh);setHasMore(fresh.length===PAGE_SIZE)}
   setAlbums(a.data||[]);await signUrls(fresh);lastRefreshRef.current=Date.now();
   if(!silent)setSyncNotice(`クラウド確認完了：${fresh.length}枚取得${fresh.length===PAGE_SIZE?'（続きあり）':''}`);
  }catch(e){setSyncNotice('更新失敗：通信または認証を確認してください');throw e}finally{fetchingRef.current=false;setRefreshing(false)}
 },[signUrls]);
 const more=useCallback(async()=>{
  if(!sessionRef.current||fetchingRef.current||loadingMore||!hasMore||tab==='albums'&&!activeAlbum)return;
  fetchingRef.current=true;setLoadingMore(true);
  try{const from=photosRef.current.length;const {data,error}=await supabase.from('photos').select('*').eq('owner_id',sessionRef.current!.user.id).order('captured_at',{ascending:false,nullsFirst:false}).order('id',{ascending:false}).range(from,from+PAGE_SIZE-1);
   if(error)throw error;const extra=(data||[]) as Photo[];setPhotos(old=>{const ids=new Set(old.map(x=>x.id));return [...old,...extra.filter(x=>!ids.has(x.id))]});setHasMore(extra.length===PAGE_SIZE);await signUrls(extra);
  }catch(e){message(e)}finally{fetchingRef.current=false;setLoadingMore(false)}
 },[loadingMore,hasMore,tab,activeAlbum,signUrls]);
 useEffect(()=>{if(session){load().catch(message)}else{setPhotos([]);setAlbums([]);setThumbs({});thumbsRef.current={};signedAtRef.current={};setSelectionMode(false);setSelected([])}},[session?.user.id,load]);
 useEffect(()=>{if(!session)return;const timer=setInterval(()=>{if(AppState.currentState==='active'&&Date.now()-lastRefreshRef.current>=30000)load(true).catch(()=>setSyncNotice('自動更新に失敗しました'))},30000);const listener=AppState.addEventListener('change',state=>{if(state==='active'&&Date.now()-lastRefreshRef.current>=10000)load(true).catch(()=>setSyncNotice('自動更新に失敗しました'))});return()=>{clearInterval(timer);listener.remove()}},[session?.user.id,load]);
 const openAlbum=async(id:string)=>{setActiveAlbum(id);const {data,error}=await supabase.from('album_photos').select('photo_id').eq('album_id',id);if(error)message(error);else setAlbumPhotoIds((data||[]).map(x=>x.photo_id))};
 const auth=async(register:boolean)=>{setBusy(true);try{const {error}=register?await supabase.auth.signUp({email:email.trim(),password}):await supabase.auth.signInWithPassword({email:email.trim(),password});if(error)throw error;if(register)Alert.alert('登録受付','メール確認が有効な場合は届いたメールのリンクを開いてからログインしてください。')}catch(e){message(e)}finally{setBusy(false)}};
 const favorite=async(p:Photo)=>{
  if(favoritePending.includes(p.id))return;
  const next=!p.favorite;
  // Optimistic update: the button and grid react before the network finishes.
  setFavoritePending(old=>[...old,p.id]);
  setPhotos(old=>old.map(x=>x.id===p.id?{...x,favorite:next}:x));
  setViewPhoto(old=>old?.id===p.id?{...old,favorite:next}:old);
  try{const {error}=await supabase.from('photos').update({favorite:next}).eq('id',p.id);if(error)throw error}
  catch(e){setPhotos(old=>old.map(x=>x.id===p.id?{...x,favorite:p.favorite}:x));setViewPhoto(old=>old?.id===p.id?{...old,favorite:p.favorite}:old);message(e)}
  finally{setFavoritePending(old=>old.filter(id=>id!==p.id))}
 };
 const save=async(items:Photo[])=>{if(busy)return;setBusy(true);setSaveProgress({done:0,total:items.length});try{const permission=await MediaLibrary.requestPermissionsAsync(true,['photo']);if(!permission.granted)throw Error('写真への追加権限が必要です');let done=0;
   for(const p of items){const {data,error}=await supabase.storage.from('photos').createSignedUrl(p.storage_path,120);if(error||!data)throw error||Error('URL取得失敗');const ext=(p.filename.split('.').pop()||'png').toLowerCase().replace(/[^a-z0-9]/g,'');const file=new File(Paths.cache,`${p.id}.${ext}`);await File.downloadFileAsync(data.signedUrl,file,{idempotent:true});await MediaLibrary.saveToLibraryAsync(file.uri);done++;setSaveProgress({done,total:items.length})}
   Alert.alert('保存完了',`${done}枚をスマホに保存しました`);setSelected([]);
 }catch(e){message(e)}finally{setBusy(false);setSaveProgress(null)}};
 const remove=async(items:Photo[])=>{setBusy(true);try{const ids=items.map(x=>x.id);const {error}=await supabase.from('photos').delete().in('id',ids);if(error)throw error;
  // Storage itself is removed by owner client after metadata deletion; failures leave orphaned private objects.
  const {error:storageError}=await supabase.storage.from('photos').remove(items.map(x=>x.storage_path));
  setPhotos(old=>old.filter(x=>!ids.includes(x.id)));setSelected([]);setViewPhoto(null);
  if(storageError)Alert.alert('写真一覧から削除しました','ストレージの後片付けに失敗しました。管理画面で確認してください。');
 }catch(e){message(e)}finally{setBusy(false)}};
 const removeFromAlbum=async(items:Photo[])=>{
  if(!activeAlbum||albumRemoving)return;
  setAlbumRemoving(true);
  try{
   const ids=items.map(p=>p.id);
   const {error}=await supabase.from('album_photos').delete().eq('album_id',activeAlbum).in('photo_id',ids);
   if(error)throw error;
   setAlbumPhotoIds(old=>old.filter(id=>!ids.includes(id)));
   setSelected([]);setViewPhoto(null);
   Alert.alert('アルバムから外しました',`${ids.length}枚をこのアルバムから外しました。すべての写真とほかのアルバムには残ります。`);
  }catch(e){message(e)}finally{setAlbumRemoving(false)}
 };
 const confirmRemoveFromAlbum=(items:Photo[])=>Alert.alert('アルバムから外す',`${items.length}枚をこのアルバムから外しますか？写真本体は削除されません。`,[{text:'キャンセル',style:'cancel'},{text:'アルバムから外す',onPress:()=>removeFromAlbum(items)}]);
 const confirmDelete=(items:Photo[])=>Alert.alert('写真を削除',`${items.length}枚をクラウドから削除します。PCの元画像は残ります。`,[{text:'キャンセル',style:'cancel'},{text:'削除する',style:'destructive',onPress:()=>remove(items)}]);
 const makeAlbum=async()=>{if(!albumName.trim())return;const {error}=await supabase.from('albums').insert({name:albumName.trim(),owner_id:session?.user.id});if(error)message(error);else{setAlbumModal(false);setAlbumName('');load().catch(message)}};
 const addAlbum=async()=>{if(!albumTarget)return;const ids=selected.length?selected:albumPickPhoto?[albumPickPhoto]:viewPhoto?[viewPhoto.id]:[];if(!ids.length)return;const {error}=await supabase.from('album_photos').upsert(ids.map(photo_id=>({album_id:albumTarget,photo_id})),{onConflict:'album_id,photo_id'});if(error)message(error);else{if(activeAlbum===albumTarget)setAlbumPhotoIds(old=>[...new Set([...old,...ids])]);setAlbumTarget(null);setAlbumPickPhoto(null);setSelected([]);Alert.alert('追加しました','アルバムに写真を追加しました')}};
 const deleteAlbum=(a:Album)=>Alert.alert('アルバムを削除',`「${a.name}」を削除しますか？アルバム内の写真自体は削除されません。`,[{text:'キャンセル',style:'cancel'},{text:'削除する',style:'destructive',onPress:async()=>{const {error}=await supabase.from('albums').delete().eq('id',a.id);if(error){message(error);return}setAlbums(old=>old.filter(x=>x.id!==a.id));if(activeAlbum===a.id){setActiveAlbum(null);setAlbumPhotoIds([]);setSelected([]);setSelectionMode(false)}}}]);
 const signOut=()=>supabase.auth.signOut().catch(message);
 const display=useMemo(()=>photos.filter(p=>activeAlbum?albumPhotoIds.includes(p.id):tab==='favorites'?p.favorite:true),[photos,activeAlbum,albumPhotoIds,tab]);
 const rows=useMemo(()=>{
  const out:GalleryRow[]=[];let current='',bucket:Photo[]=[];
  const flush=()=>{if(bucket.length){for(let i=0;i<bucket.length;i+=3){out.push({kind:'photos',key:`${current}-${i}`,items:bucket.slice(i,i+3)})}bucket=[]}};
  for(const p of display){const m=monthOf(p);if(m!==current){flush();current=m;out.push({kind:'month',key:`month-${m}`,title:monthTitle(m)})}bucket.push(p)}flush();return out;
 },[display]);
 // Freeze the order of pictures when the viewer opens, so background refreshes
 // and favorite toggles do not unexpectedly jump the viewer to another image.
 const viewerPhotos=useMemo(()=>viewerIds.map(id=>photos.find(p=>p.id===id)).filter((p):p is Photo=>!!p),[viewerIds,photos]);
 const openViewer=(p:Photo)=>{
  const ids=display.map(x=>x.id);
  prefetchedViewerRef.current=new Set();
  viewerClosingRef.current=false;
  viewerTouchRef.current=null;
  viewerDismissEnabledRef.current=true;
  resetViewerDrag();
  setViewerInitialIndex(Math.max(0,ids.indexOf(p.id)));
  setViewerIds(ids);
  setViewPhoto(p);
 };
 const prefetchNeighbors=useCallback((index:number,items:Photo[])=>{
  const urls=items.slice(Math.max(0,index-1),Math.min(items.length,index+2))
   .filter((_,localIndex)=>Math.max(0,index-1)+localIndex!==index)
   .map(x=>thumbsRef.current[x.storage_path]).filter((url):url is string=>!!url);
  if(urls.length)CachedImage.prefetch(urls,'memory-disk').catch(()=>{});
 },[]);
 const resetViewerDrag=useCallback(()=>{
  viewerTranslateY.setValue(0);
  viewerBackdrop.setValue(1);
 },[viewerBackdrop,viewerTranslateY]);
 const closeViewer=useCallback(()=>{
  viewerClosingRef.current=false;
  viewerTouchRef.current=null;
  setViewPhoto(null);
  resetViewerDrag();
 },[resetViewerDrag]);
 const finishViewerDismiss=useCallback((direction:number)=>{
  if(viewerClosingRef.current)return;
  viewerClosingRef.current=true;
  Animated.parallel([
   Animated.timing(viewerTranslateY,{toValue:direction>0?320:-320,duration:160,useNativeDriver:true}),
   Animated.timing(viewerBackdrop,{toValue:0,duration:180,useNativeDriver:true})
  ]).start(()=>{closeViewer()});
 },[closeViewer,viewerBackdrop,viewerTranslateY]);
 // Capture one-finger vertical gestures before the nested zoom ScrollView takes them.
 // Keep horizontal paging and pinch gestures reserved for their own handlers.
 const onViewerTouchStart=(event:any)=>{
  const touches=event.nativeEvent.touches;
  if(touches?.length!==1){viewerTouchRef.current=null;return}
  viewerTouchRef.current={x:touches[0].pageX,y:touches[0].pageY,time:Date.now()};
 };
 const onViewerTouchEnd=(event:any)=>{
  const touch=viewerTouchRef.current;
  viewerTouchRef.current=null;
  if(!touch||!viewerDismissEnabledRef.current||viewerClosingRef.current)return;
  const changed=event.nativeEvent.changedTouches;
  if(!changed?.length)return;
  const dx=changed[0].pageX-touch.x;
  const dy=changed[0].pageY-touch.y;
  const dt=Math.max(1,Date.now()-touch.time);
  if(Math.abs(dy)>Math.abs(dx)*1.18&&
     (Math.abs(dy)>=52||(Math.abs(dy)>=26&&Math.abs(dy)/dt>0.28))){
    finishViewerDismiss(dy>=0?1:-1);
  }
 };
 const shouldDismissGesture=(evt:any,gesture:{dx:number,dy:number})=>
  viewerDismissEnabledRef.current&&
  (evt.nativeEvent.touches?.length??1)===1&&
  Math.abs(gesture.dy)>6&&
  Math.abs(gesture.dy)>Math.abs(gesture.dx)*1.22;
 const viewerPanResponder=useMemo(()=>PanResponder.create({
  onMoveShouldSetPanResponder:shouldDismissGesture,
  onMoveShouldSetPanResponderCapture:shouldDismissGesture,
  onPanResponderTerminationRequest:()=>false,
  onPanResponderMove:(_evt,gesture)=>{
   if(!viewerDismissEnabledRef.current)return;
   viewerTranslateY.setValue(gesture.dy);
   const fade=Math.max(0.45,1-Math.min(Math.abs(gesture.dy)/260,0.55));
   viewerBackdrop.setValue(fade);
  },
  onPanResponderRelease:(_evt,gesture)=>{
   if(Math.abs(gesture.dy)>52||(Math.abs(gesture.dy)>26&&Math.abs(gesture.vy)>0.50)){finishViewerDismiss(gesture.dy>=0?1:-1);return}
   Animated.parallel([
    Animated.spring(viewerTranslateY,{toValue:0,useNativeDriver:true,bounciness:6}),
    Animated.timing(viewerBackdrop,{toValue:1,duration:160,useNativeDriver:true})
   ]).start();
  },
  onPanResponderTerminate:()=>{
   Animated.parallel([
    Animated.spring(viewerTranslateY,{toValue:0,useNativeDriver:true,bounciness:6}),
    Animated.timing(viewerBackdrop,{toValue:1,duration:160,useNativeDriver:true})
   ]).start();
  }
 }),[finishViewerDismiss,viewerBackdrop,viewerTranslateY]);
 const getSelected=()=>photos.filter(p=>selected.includes(p.id));
 useEffect(()=>{if(!viewPhoto){viewerDismissEnabledRef.current=true;prefetchedViewerRef.current=new Set()}},[viewPhoto]);
 if(!ready)return <View style={styles.center}><ActivityIndicator color={purple}/></View>;
 if(!session)return <KeyboardAvoidingView style={styles.auth} behavior={Platform.OS==='ios'?'padding':undefined}><Text style={styles.logo}>◈</Text><Text style={styles.brand}>VRC Memory Bridge</Text><Text style={styles.subtitle}>VRChatの思い出を、いつでも。</Text><View style={{height:38}}/><Label>メールアドレス</Label><TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" placeholderTextColor={muted}/><Label>パスワード（6文字以上）</Label><TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry placeholder="••••••••" placeholderTextColor={muted}/><Btn text="ログイン" onPress={()=>auth(false)} disabled={busy}/><Btn text="アカウントを作成" secondary onPress={()=>auth(true)} disabled={busy}/></KeyboardAvoidingView>;
 return <SafeAreaView style={styles.root}><StatusBar barStyle="light-content"/><View style={styles.header}><View style={{flex:1}}><Text style={styles.overline}>YOUR VRCHAT MEMORIES</Text><Text style={styles.heading}>{activeAlbum?albums.find(x=>x.id===activeAlbum)?.name:tab==='favorites'?'お気に入り':tab==='albums'?'アルバム':tab==='shared'?'共有アルバム':'すべての写真'}</Text></View><View style={{alignItems:'flex-end',gap:12}}><Pressable onPress={signOut}><Text style={{color:muted}}>ログアウト</Text></Pressable><Pressable accessibilityLabel="写真一覧を更新" onPress={()=>load().catch(message)} disabled={refreshing} style={{paddingVertical:6,paddingHorizontal:10,borderWidth:1,borderColor:line,borderRadius:10}}><Text style={{color:purple,fontWeight:'700'}}>{refreshing?'更新中…':'↻ 更新'}</Text></Pressable></View></View>
 {!!syncNotice&&<Text style={{color:muted,fontSize:11,paddingHorizontal:18,paddingBottom:6}}>{syncNotice}</Text>}
 {activeAlbum&&<Pressable onPress={()=>{setActiveAlbum(null);setAlbumPhotoIds([]);setSelected([]);setSelectionMode(false)}} style={{paddingHorizontal:18,paddingBottom:12}}><Text style={{color:purple}}>‹ アルバム一覧に戻る</Text></Pressable>}
 {tab==='shared'?<SharedAlbums userId={session.user.id} myPhotos={photos}/>:tab==='albums'&&!activeAlbum?<ScrollView style={{flex:1}} contentContainerStyle={{padding:16,gap:12}}><Btn text="＋ 新しいアルバム" onPress={()=>setAlbumModal(true)}/>{albums.map(a=><Pressable key={a.id} style={styles.album} onPress={()=>openAlbum(a.id)}><Text style={{fontSize:30}}>▧</Text><View style={{flex:1}}><Text style={styles.albumName}>{a.name}</Text><Text style={styles.small}>タップして写真を見る</Text></View><Pressable accessibilityRole="button" onPress={()=>deleteAlbum(a)} hitSlop={12} style={{padding:8}}><Text style={{color:'#FF828D'}}>削除</Text></Pressable></Pressable>)}{!albums.length&&<Text style={styles.empty}>アルバムを作って写真を整理しよう！</Text>}</ScrollView>:
 <FlatList data={rows} keyExtractor={x=>x.key} contentContainerStyle={{paddingHorizontal:16,paddingBottom:110}} refreshControl={<RefreshControl refreshing={refreshing} tintColor={purple} onRefresh={()=>load().catch(message)}/>} ListHeaderComponent={<View style={styles.galleryHeader}><Text style={styles.count}>{display.length} 枚{hasMore?'（さらに読み込み可能）':''}</Text><Pressable accessibilityRole="button" accessibilityLabel={selectionMode?'複数選択を終了':'複数選択を開始'} accessibilityState={{selected:selectionMode}} onPress={()=>{setSelectionMode(v=>!v);setSelected([])}} style={[styles.selectToggle,selectionMode&&styles.selectToggleActive]}><Text style={{color:selectionMode?'#171026':purple,fontWeight:'800'}}>{selectionMode?'✓ 完了':'☑ 選択'}</Text></Pressable></View>} ListEmptyComponent={<Text style={styles.empty}>写真がまだありません。PCからアップロードするとここに表示されます。</Text>} onEndReached={more} onEndReachedThreshold={0.6} ListFooterComponent={loadingMore?<ActivityIndicator color={purple} style={{padding:18}}/>:undefined} renderItem={({item})=>item.kind==='month'?<Text style={styles.month}>{item.title}</Text>:<View style={{flexDirection:'row'}}>{item.items.map(p=><Pressable key={p.id} onLongPress={()=>{setSelectionMode(true);setSelected(old=>old.includes(p.id)?old:[...old,p.id])}} onPress={()=>selectionMode?setSelected(old=>old.includes(p.id)?old.filter(id=>id!==p.id):[...old,p.id]):openViewer(p)} style={{width:cell,height:cell,marginRight:4,marginBottom:4,backgroundColor:panel,borderRadius:10,overflow:'hidden'}}>{thumbs[p.storage_path]?<CachedImage source={{uri:thumbs[p.storage_path]}} cachePolicy="memory-disk" recyclingKey={p.id} contentFit="cover" transition={0} style={{width:'100%',height:'100%'}}/>:<View style={styles.center}><Text style={styles.small}>PHOTO</Text></View>}{selected.includes(p.id)&&<View style={styles.check}><Text style={{color:'#131322',fontWeight:'900'}}>✓</Text></View>}{!selectionMode&&<Pressable accessibilityRole="button" accessibilityLabel={p.favorite?'お気に入りを解除':'お気に入りに登録'} accessibilityState={{selected:!!p.favorite,disabled:favoritePending.includes(p.id)}} disabled={favoritePending.includes(p.id)} hitSlop={6} onPress={e=>{e.stopPropagation();favorite(p)}} style={[styles.thumbnailHeartButton,p.favorite&&styles.thumbnailHeartButtonActive]}><Text style={[styles.thumbnailHeartIcon,p.favorite&&styles.thumbnailHeartIconActive]}>{p.favorite?'♥':'♡'}</Text></Pressable>}</Pressable>)}</View>}/>}
 {selectionMode&&<View style={styles.selection}><Text style={{color:white,fontWeight:'bold'}}>{selected.length}枚を選択</Text><Pressable onPress={()=>setSelected([])}><Text style={{color:muted}}>解除</Text></Pressable><Pressable onPress={()=>save(getSelected())} disabled={busy||!selected.length} style={!selected.length?styles.disabledAction:undefined}><Text style={{color:purple}}>保存</Text></Pressable><Pressable onPress={()=>setAlbumTarget('choose')} disabled={!selected.length} style={!selected.length?styles.disabledAction:undefined}><Text style={{color:purple}}>整理</Text></Pressable><Pressable onPress={()=>activeAlbum?confirmRemoveFromAlbum(getSelected()):confirmDelete(getSelected())} disabled={busy||albumRemoving||!selected.length} style={!selected.length?styles.disabledAction:undefined}><Text style={{color:'#FF828D'}}>{activeAlbum?'アルバムから外す':'写真を削除'}</Text></Pressable></View>}
 <View style={styles.nav}>{([['all','▦','写真'],['favorites','♥','お気に入り'],['albums','▣','アルバム'],['shared','♧','共有']] as const).map(([id,icon,label])=><Pressable key={id} onPress={()=>{setTab(id);setActiveAlbum(null);setSelected([]);setSelectionMode(false)}} style={styles.navItem}><Text style={{fontSize:24,color:tab===id?purple:muted}}>{icon}</Text><Text style={{fontSize:11,color:tab===id?purple:muted}}>{label}</Text></Pressable>)}</View>
 <Modal visible={!!viewPhoto} animationType="fade" onRequestClose={closeViewer}>
  <View style={styles.viewerModalRoot}>
   <Animated.View pointerEvents="none" style={[styles.viewerBackdrop,{opacity:viewerBackdrop}]}/>
   <SafeAreaView style={styles.viewer}>
   <View style={styles.viewerBar}>
    <Pressable onPress={closeViewer}><Text style={styles.viewerBtn}>✕ 閉じる</Text></Pressable>
    <View style={{flex:1,alignItems:'flex-end',marginLeft:14}}><Text style={styles.small} numberOfLines={1}>{viewPhoto?.filename}</Text><Text style={styles.small}>{Math.max(0,viewerPhotos.findIndex(p=>p.id===viewPhoto?.id))+1} / {viewerPhotos.length}</Text></View>
   </View>
   <Text style={styles.viewerHint}>←→ 写真を切り替え　↑↓ で一覧へ戻る</Text>
   <Animated.View style={{flex:1,transform:[{translateY:viewerTranslateY}]}} {...viewerPanResponder.panHandlers} onTouchStart={onViewerTouchStart} onTouchEnd={onViewerTouchEnd} onTouchCancel={()=>{viewerTouchRef.current=null}}>
   {viewPhoto&&viewerPhotos.length>0&&<FlatList
    data={viewerPhotos}
    horizontal
    pagingEnabled
    showsHorizontalScrollIndicator={false}
    initialScrollIndex={Math.min(viewerInitialIndex,viewerPhotos.length-1)}
    getItemLayout={(_data,index)=>({length:width,offset:width*index,index})}
    keyExtractor={item=>item.id}
    initialNumToRender={2}
    maxToRenderPerBatch={2}
    windowSize={3}
    onMomentumScrollEnd={event=>{
     const index=Math.max(0,Math.min(viewerPhotos.length-1,Math.round(event.nativeEvent.contentOffset.x/width)));
     const next=viewerPhotos[index];
     if(next&&next.id!==viewPhoto.id)setViewPhoto(next);
    }}
    renderItem={({item})=><View style={{width,flex:1}}>
     <ScrollView
      style={{flex:1}}
      contentContainerStyle={{flexGrow:1,alignItems:'center',justifyContent:'center'}}
      minimumZoomScale={1}
      maximumZoomScale={5}
      bouncesZoom
      alwaysBounceVertical={false}
      bounces={false}
      scrollEventThrottle={16}
      onScroll={event=>{const zoomScale=event.nativeEvent.zoomScale??1;viewerDismissEnabledRef.current=zoomScale<=1.02}}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}>
      {thumbs[item.storage_path]?<CachedImage
       source={{uri:thumbs[item.storage_path]}}
       cachePolicy="memory-disk"
       contentFit="contain"
       transition={0}
       onLoad={()=>{
        if(item.id!==viewPhoto?.id||prefetchedViewerRef.current.has(item.id))return;
        prefetchedViewerRef.current.add(item.id);
        const index=viewerPhotos.findIndex(x=>x.id===item.id);
        if(index>=0)prefetchNeighbors(index,viewerPhotos);
       }}
       style={{width,height:Math.max(300,width*1.35)}}
      />:<ActivityIndicator color={purple}/>}
     </ScrollView>
    </View>}
   />}
   </Animated.View>
   <View style={styles.viewerActions}>{viewPhoto&&<>
    <Pressable disabled={favoritePending.includes(viewPhoto.id)} onPress={()=>favorite(viewPhoto)}><Text style={styles.viewerBtn}>{viewPhoto.favorite?'♥ 登録済み':'♡ お気に入り'}</Text></Pressable>
    <Pressable disabled={busy} onPress={()=>save([viewPhoto])}><Text style={styles.viewerBtn}>{saveProgress?'保存中…':'↓ 保存'}</Text></Pressable>
    <Pressable onPress={()=>{setAlbumPickPhoto(viewPhoto.id);setViewPhoto(null);setAlbumTarget('choose')}}><Text style={styles.viewerBtn}>＋ 整理</Text></Pressable>
    <Pressable disabled={busy||albumRemoving} onPress={()=>activeAlbum?confirmRemoveFromAlbum([viewPhoto]):confirmDelete([viewPhoto])}><Text style={[styles.viewerBtn,{color:'#FF828D'}]}>{activeAlbum?'アルバムから外す':'写真を削除'}</Text></Pressable>
   </>}</View>
   </SafeAreaView>
  </View>
 </Modal>
 <Modal visible={albumModal} transparent animationType="fade" onRequestClose={()=>setAlbumModal(false)}><View style={styles.scrim}><View style={styles.dialog}><Text style={styles.albumName}>新しいアルバム</Text><TextInput style={styles.input} value={albumName} onChangeText={setAlbumName} placeholder="アルバム名" placeholderTextColor={muted}/><Btn text="作成" onPress={makeAlbum}/><Btn text="キャンセル" secondary onPress={()=>setAlbumModal(false)}/></View></View></Modal>
 <Modal visible={!!albumTarget} transparent animationType="slide" onRequestClose={()=>setAlbumTarget(null)}><View style={styles.scrim}><ScrollView style={[styles.dialog,{maxHeight:'70%'}]}><Text style={styles.albumName}>追加先のアルバム</Text>{albums.map(a=><Pressable key={a.id} onPress={()=>setAlbumTarget(a.id)} style={[styles.album,{backgroundColor:albumTarget===a.id?'#35345F':panel}]}><Text style={styles.albumName}>{a.name}</Text></Pressable>)}{albums.length>0&&albumTarget!=='choose'&&<Btn text="ここに追加" onPress={addAlbum}/>}<Btn text="閉じる" secondary onPress={()=>{setAlbumTarget(null);setAlbumPickPhoto(null)}}/></ScrollView></View></Modal>
 {busy&&<View style={styles.blocker} pointerEvents="auto"><View style={{backgroundColor:panel,padding:24,borderRadius:18,alignItems:'center',gap:12,minWidth:210}}><ActivityIndicator color={purple} size="large"/><Text style={{color:white,fontWeight:'700'}}>{saveProgress?`保存中… ${saveProgress.done}/${saveProgress.total}枚`:'処理中…'}</Text></View></View>}
 </SafeAreaView>
}
const styles=StyleSheet.create({root:{flex:1,backgroundColor:bg},viewerModalRoot:{flex:1,backgroundColor:bg},viewerBackdrop:{...StyleSheet.absoluteFill,backgroundColor:bg},center:{flex:1,alignItems:'center',justifyContent:'center'},auth:{flex:1,backgroundColor:bg,justifyContent:'center',padding:28},logo:{fontSize:54,color:purple,textAlign:'center'},brand:{fontSize:27,fontWeight:'800',color:white,textAlign:'center',marginTop:8},subtitle:{fontSize:14,color:muted,textAlign:'center',marginTop:12},label:{fontSize:12,color:muted,marginBottom:8,marginTop:12},input:{height:52,borderRadius:14,paddingHorizontal:16,borderColor:line,borderWidth:1,backgroundColor:panel,color:white,marginBottom:12},btn:{backgroundColor:purple,paddingVertical:15,paddingHorizontal:18,borderRadius:13,alignItems:'center',marginTop:10},btnSecondary:{backgroundColor:panel,borderWidth:1,borderColor:line},btnText:{fontWeight:'800',color:'#171026'},header:{paddingHorizontal:18,paddingTop:18,paddingBottom:20,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},overline:{fontSize:10,letterSpacing:2,color:purple,fontWeight:'800',marginBottom:6},heading:{color:white,fontSize:29,fontWeight:'900'},small:{color:muted,fontSize:12},count:{color:muted,fontSize:12,flexShrink:1},galleryHeader:{minHeight:46,marginBottom:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12},selectToggle:{borderWidth:1,borderColor:purple,borderRadius:10,paddingHorizontal:14,paddingVertical:9,minWidth:80,alignItems:'center'},selectToggleActive:{backgroundColor:purple},disabledAction:{opacity:.35},month:{color:white,fontSize:17,fontWeight:'800',marginTop:13,marginBottom:10},empty:{color:muted,textAlign:'center',lineHeight:24,marginTop:65,paddingHorizontal:25},check:{position:'absolute',right:8,top:8,backgroundColor:purple,width:23,height:23,borderRadius:13,alignItems:'center',justifyContent:'center'},thumbnailHeartButton:{position:'absolute',left:5,bottom:5,width:34,height:34,borderRadius:17,backgroundColor:'rgba(10,14,25,0.68)',borderWidth:1,borderColor:'rgba(255,255,255,0.55)',alignItems:'center',justifyContent:'center'},thumbnailHeartButtonActive:{borderColor:'rgba(255,141,164,0.8)'},thumbnailHeartIcon:{fontSize:25,lineHeight:29,color:'#FFFFFF',fontWeight:'700',textAlign:'center'},thumbnailHeartIconActive:{color:'#FF8DA4'},nav:{flexDirection:'row',justifyContent:'space-between',borderTopColor:line,borderTopWidth:1,backgroundColor:'#101727',paddingTop:14,paddingBottom:18},navItem:{flex:1,alignItems:'center',justifyContent:'center',gap:4,minHeight:56},selection:{backgroundColor:'#292541',padding:13,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},album:{flexDirection:'row',gap:16,padding:20,alignItems:'center',backgroundColor:panel,borderRadius:15},albumName:{color:white,fontWeight:'800',fontSize:17},viewer:{flex:1,backgroundColor:bg},viewerBar:{padding:18,paddingBottom:10,flexDirection:'row',justifyContent:'space-between'},viewerHint:{color:muted,fontSize:11,paddingHorizontal:18,paddingBottom:8},viewerActions:{padding:16,paddingBottom:28,flexDirection:'row',justifyContent:'space-between'},viewerBtn:{color:purple,fontWeight:'700'},scrim:{flex:1,justifyContent:'center',backgroundColor:'#000A',padding:25},dialog:{backgroundColor:'#1C2334',padding:22,borderRadius:20,gap:8},blocker:{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:'#0006',alignItems:'center',justifyContent:'center'}});
