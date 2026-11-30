import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,Alert,Animated,FlatList,Modal,PanResponder,Pressable,SafeAreaView,ScrollView,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {File,Paths} from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';
import {Image as CachedImage} from 'expo-image';
import {Photo,supabase} from './supabase';

const bg='#0A0E19',panel='#151C2D',purple='#A997FF',white='#F3F4FF',muted='#98A2B9';
type SharedAlbum={id:string;name:string;owner_id:string;created_at:string};
type Membership={album_id:string;user_id:string;accepted:boolean};
type SharedPhotoRow={photo_id:string;added_by:string;photo:Photo|null};
const errorMessage=(e:unknown)=>e instanceof Error?e.message:String(e);
function Action({title,onPress,disabled=false}:{title:string;onPress:()=>void;disabled?:boolean}){
 return <Pressable disabled={disabled} onPress={onPress} style={{padding:12,backgroundColor:panel,borderRadius:11,opacity:disabled?.4:1}}><Text style={{color:purple,fontWeight:'700',textAlign:'center'}}>{title}</Text></Pressable>;
}
export default function SharedAlbums({userId,myPhotos}:{userId:string;myPhotos:Photo[]}){
 const [albums,setAlbums]=useState<SharedAlbum[]>([]),[members,setMembers]=useState<Membership[]>([]);
 const [opened,setOpened]=useState<SharedAlbum|null>(null),[rows,setRows]=useState<SharedPhotoRow[]>([]);
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[removeEmail,setRemoveEmail]=useState('');
 const [pick,setPick]=useState(false),[chosen,setChosen]=useState<string[]>([]);
 const [busy,setBusy]=useState(false),[urls,setUrls]=useState<Record<string,string>>({});
 const [preview,setPreview]=useState<Photo|null>(null);
 const [previewIndex,setPreviewIndex]=useState(0);
 const [pickerUrls,setPickerUrls]=useState<Record<string,string>>({});
 const [pickerLoading,setPickerLoading]=useState(false);
 const {width:screenWidth}=useWindowDimensions();
 const gridGap=7;
 const tileSize=Math.max(75,Math.floor((screenWidth-32-24-2*gridGap)/3));
 // Same gesture model as the personal photo viewer (v0.6.0).
 const viewerOffsetY=useRef(new Animated.Value(0)).current;
 const viewerOpacity=useRef(new Animated.Value(1)).current;
 const closingRef=useRef(false);
 const dismissEnabledRef=useRef(true);
 const touchRef=useRef<{x:number,y:number,time:number}|null>(null);
 const previewRef=useRef<Photo|null>(null);
 const prefetchedRef=useRef<Set<string>>(new Set());
 const previewRows=useMemo(()=>rows.filter(r=>!!r.photo),[rows]);
 const setCurrentPreview=(photo:Photo|null)=>{previewRef.current=photo;setPreview(photo)};
 const resetDrag=useCallback(()=>{viewerOffsetY.setValue(0);viewerOpacity.setValue(1)},[viewerOffsetY,viewerOpacity]);
 const openPreview=(index:number)=>{
  closingRef.current=false;touchRef.current=null;dismissEnabledRef.current=true;
  prefetchedRef.current=new Set();resetDrag();
  setPreviewIndex(index);setCurrentPreview(previewRows[index]?.photo||null);
 };
 const closePreview=useCallback(()=>{
  closingRef.current=false;touchRef.current=null;dismissEnabledRef.current=true;
  setCurrentPreview(null);resetDrag();
 },[resetDrag]);
 const dismissPreview=useCallback((direction:number)=>{
  if(closingRef.current)return;
  closingRef.current=true;
  Animated.parallel([
   Animated.timing(viewerOffsetY,{toValue:direction>0?320:-320,duration:160,useNativeDriver:true}),
   Animated.timing(viewerOpacity,{toValue:0,duration:180,useNativeDriver:true})
  ]).start(()=>closePreview());
 },[viewerOffsetY,viewerOpacity,closePreview]);
 // Touch fallback catches a first swipe intercepted by the nested zoomable ScrollView.
 const onViewerTouchStart=(event:any)=>{
  const touches=event.nativeEvent.touches;
  if(touches?.length!==1){touchRef.current=null;return}
  touchRef.current={x:touches[0].pageX,y:touches[0].pageY,time:Date.now()};
 };
 const onViewerTouchEnd=(event:any)=>{
  const touch=touchRef.current;touchRef.current=null;
  if(!touch||!dismissEnabledRef.current||closingRef.current)return;
  const changed=event.nativeEvent.changedTouches;
  if(!changed?.length)return;
  const dx=changed[0].pageX-touch.x,dy=changed[0].pageY-touch.y;
  const dt=Math.max(1,Date.now()-touch.time);
  if(Math.abs(dy)>Math.abs(dx)*1.18&&
    (Math.abs(dy)>=52||(Math.abs(dy)>=26&&Math.abs(dy)/dt>0.28)))
   dismissPreview(dy>=0?1:-1);
 };
 const verticalPan=useMemo(()=>PanResponder.create({
  onMoveShouldSetPanResponder:(event,g)=>dismissEnabledRef.current&&
   (event.nativeEvent.touches?.length??1)===1&&
   Math.abs(g.dy)>6&&Math.abs(g.dy)>Math.abs(g.dx)*1.22,
  onMoveShouldSetPanResponderCapture:(event,g)=>dismissEnabledRef.current&&
   (event.nativeEvent.touches?.length??1)===1&&
   Math.abs(g.dy)>6&&Math.abs(g.dy)>Math.abs(g.dx)*1.22,
  onPanResponderTerminationRequest:()=>false,
  onPanResponderMove:(_,g)=>{
   if(!dismissEnabledRef.current)return;
   viewerOffsetY.setValue(g.dy);
   viewerOpacity.setValue(Math.max(.45,1-Math.min(Math.abs(g.dy)/260,.55)));
  },
  onPanResponderRelease:(_,g)=>{
   if(Math.abs(g.dy)>52||(Math.abs(g.dy)>26&&Math.abs(g.vy)>.50)){
    dismissPreview(g.dy>=0?1:-1);return;
   }
   Animated.parallel([
    Animated.spring(viewerOffsetY,{toValue:0,useNativeDriver:true,bounciness:6}),
    Animated.timing(viewerOpacity,{toValue:1,duration:160,useNativeDriver:true})
   ]).start();
  },
  onPanResponderTerminate:()=>{
   Animated.parallel([
    Animated.spring(viewerOffsetY,{toValue:0,useNativeDriver:true,bounciness:6}),
    Animated.timing(viewerOpacity,{toValue:1,duration:160,useNativeDriver:true})
   ]).start();
  }
 }),[dismissPreview,viewerOffsetY,viewerOpacity]);
 useEffect(()=>{if(!preview){dismissEnabledRef.current=true;prefetchedRef.current=new Set()}},[preview]);
 // The picker signs only the current user's photos. A shared album never grants
 // access to unshared photos; storage authorization is still enforced server-side.
 useEffect(()=>{
  if(!pick){setPickerLoading(false);return}
  let cancelled=false;
  (async()=>{
   setPickerLoading(true);
   const paths=[...new Set(myPhotos.map(p=>p.storage_path))];
   const links:Record<string,string>={};
   for(let i=0;i<paths.length;i+=100){
    const batch=paths.slice(i,i+100);
    const {data,error}=await supabase.storage.from('photos').createSignedUrls(batch,3600);
    if(error)throw error;
    (data||[]).forEach((item,index)=>{if(item.signedUrl)links[batch[index]]=item.signedUrl});
   }
   if(!cancelled)setPickerUrls(links);
  })().catch(e=>{if(!cancelled)notify(e)}).finally(()=>{if(!cancelled)setPickerLoading(false)});
  return ()=>{cancelled=true};
 },[pick,myPhotos]);
 const notify=(e:unknown)=>Alert.alert('共有アルバム',errorMessage(e));
 const load=useCallback(async()=>{
  const [{data:a,error:ae},{data:m,error:me}]=await Promise.all([
   supabase.from('shared_albums').select('*').order('created_at',{ascending:false}),
   supabase.from('shared_album_members').select('album_id,user_id,accepted').eq('user_id',userId)
  ]);
  if(ae)throw ae;if(me)throw me;
  setAlbums((a||[]) as SharedAlbum[]);setMembers((m||[]) as Membership[]);
 },[userId]);
 const refreshPhotos=useCallback(async(albumId:string)=>{
  const {data,error}=await supabase.from('shared_album_photos')
   .select('photo_id,added_by,photo:photos(id,owner_id,filename,storage_path,created_at,captured_at,favorite)')
   .eq('album_id',albumId).order('created_at',{ascending:false});
  if(error)throw error;
  const next=(data||[]).map((r:any):SharedPhotoRow=>({photo_id:r.photo_id,added_by:r.added_by,photo:Array.isArray(r.photo)?r.photo[0]||null:r.photo||null})).filter(x=>x.photo);
  setRows(next);
  const unique=[...new Set(next.map(x=>x.photo!.storage_path))];
  const signed:Record<string,string>={};
  for(let k=0;k<unique.length;k+=100){
   const slice=unique.slice(k,k+100);
   const {data:links,error:signError}=await supabase.storage.from('photos').createSignedUrls(slice,3600);
   if(signError)throw signError;
   (links||[]).forEach((x,i)=>{if(x.signedUrl)signed[slice[i]]=x.signedUrl});
  }
  setUrls(signed);
 },[]);
 useEffect(()=>{load().catch(notify)},[load]);
 const run=async(action:()=>Promise<void>)=>{if(busy)return;setBusy(true);try{await action()}catch(e){notify(e)}finally{setBusy(false)}};
 const create=()=>run(async()=>{
  if(!name.trim())return;
  const {error}=await supabase.from('shared_albums').insert({name:name.trim(),owner_id:userId});if(error)throw error;
  setName('');await load();
 });
 const invite=()=>run(async()=>{
  if(!opened||!email.trim())return;
  const {error}=await supabase.rpc('invite_to_shared_album',{p_album:opened.id,p_email:email.trim()});if(error)throw error;
  setEmail('');Alert.alert('招待しました','相手がアプリの共有タブで承認すると参加できます。');
 });
 const removeMember=()=>{
  if(!opened||!removeEmail.trim())return;
  Alert.alert('メンバーを解除',`${removeEmail.trim()} の参加権限を解除しますか？`,[
   {text:'キャンセル',style:'cancel'},
   {text:'解除',style:'destructive',onPress:()=>run(async()=>{
    const {error}=await supabase.rpc('remove_shared_album_member',{p_album:opened.id,p_email:removeEmail.trim()});if(error)throw error;
    setRemoveEmail('');Alert.alert('解除しました','このメンバーは以降、アルバムを閲覧できません。');
   })}
  ]);
 };
 const respond=(album:SharedAlbum,accept:boolean)=>run(async()=>{
  const {error}=await supabase.rpc('respond_to_shared_invite',{p_album:album.id,p_accept:accept});if(error)throw error;
  await load();
 });
 const openAlbum=(album:SharedAlbum)=>run(async()=>{
  await refreshPhotos(album.id);setOpened(album);setPick(false);setChosen([]);
 });
 const addPhotos=()=>run(async()=>{
  if(!opened||!chosen.length)return;
  const {error}=await supabase.from('shared_album_photos').upsert(chosen.map(id=>({album_id:opened.id,photo_id:id,added_by:userId})),{onConflict:'album_id,photo_id',ignoreDuplicates:true});
  if(error)throw error;
  setChosen([]);setPick(false);await refreshPhotos(opened.id);
  Alert.alert('共有しました',`${chosen.length}枚を共有アルバムに追加しました。`);
 });
 const removePhoto=(row:SharedPhotoRow)=>{
  if(!opened)return;
  Alert.alert('共有から外す','共有アルバムから外しますか？元の写真は削除されません。',[
   {text:'キャンセル',style:'cancel'},
   {text:'外す',style:'destructive',onPress:()=>run(async()=>{
    const {error}=await supabase.from('shared_album_photos').delete().eq('album_id',opened.id).eq('photo_id',row.photo_id);
    if(error)throw error;await refreshPhotos(opened.id);
   })}
  ]);
 };
 const deleteAlbum=()=>{
  if(!opened)return;
  Alert.alert('共有アルバムを削除','共有アルバムとメンバー・共有登録を削除します。元の写真は残ります。',[
   {text:'キャンセル',style:'cancel'},
   {text:'削除',style:'destructive',onPress:()=>run(async()=>{
    const {error}=await supabase.from('shared_albums').delete().eq('id',opened.id);if(error)throw error;
    setOpened(null);setRows([]);closePreview();await load();
   })}
  ]);
 };
 const leaveAlbum=()=>{
  if(!opened)return;
  Alert.alert('アルバムを退出','共有アルバムから退出しますか？',[
   {text:'キャンセル',style:'cancel'},
   {text:'退出',style:'destructive',onPress:()=>run(async()=>{
    const {error}=await supabase.rpc('respond_to_shared_invite',{p_album:opened.id,p_accept:false});if(error)throw error;
    setOpened(null);setRows([]);closePreview();await load();
   })}
  ]);
 };
 const savePreview=()=>run(async()=>{
  if(!preview)return;
  const permission=await MediaLibrary.requestPermissionsAsync(true,['photo']);
  if(!permission.granted)throw Error('写真への追加権限が必要です');
  const {data,error}=await supabase.storage.from('photos').createSignedUrl(preview.storage_path,120);
  if(error||!data)throw error||Error('保存用URLが取得できません');
  const ext=(preview.filename.split('.').pop()||'png').toLowerCase().replace(/[^a-z0-9]/g,'');
  const file=new File(Paths.cache,`${preview.id}.${ext}`);
  await File.downloadFileAsync(data.signedUrl,file,{idempotent:true});
  await MediaLibrary.saveToLibraryAsync(file.uri);
  Alert.alert('保存しました','写真をスマホのライブラリに保存しました');
 });
 const textInputStyle={padding:12,borderWidth:1,borderColor:'#293248',backgroundColor:panel,borderRadius:11,color:white,marginTop:8} as const;
 const member=(a:SharedAlbum)=>a.owner_id===userId||members.some(m=>m.album_id===a.id&&m.accepted);
 return <View style={{flex:1,backgroundColor:bg}}><ScrollView style={{flex:1,backgroundColor:bg}} contentContainerStyle={{padding:16,paddingBottom:110,gap:12}}>
  <Text style={{color:muted,fontSize:12}}>招待制 · 写真は選んだものだけ共有されます</Text>
  {busy&&<ActivityIndicator color={purple}/>}
  {!opened?<>
   <Action title="↻ 共有アルバムを更新" onPress={()=>run(load)} disabled={busy}/>
   <Text style={{color:white,fontSize:18,fontWeight:'800'}}>新しい共有アルバム</Text>
   <TextInput style={textInputStyle} placeholder="アルバム名" placeholderTextColor={muted} value={name} onChangeText={setName} maxLength={100}/>
   <Action title="＋ 作成" onPress={create} disabled={busy||!name.trim()}/>
   <Text style={{color:white,fontSize:18,fontWeight:'800',marginTop:12}}>参加中・招待されたアルバム</Text>
   {albums.map(a=>{
    const accepted=member(a);
    return <View key={a.id} style={{padding:16,backgroundColor:panel,borderRadius:15,gap:10}}>
     <Text style={{color:white,fontSize:17,fontWeight:'800'}}>{a.name}</Text>
     <Text style={{color:muted,fontSize:12}}>{a.owner_id===userId?'あなたが管理者':accepted?'参加中':'招待が届いています'}</Text>
     {accepted?<Action title="アルバムを開く" onPress={()=>openAlbum(a)} disabled={busy}/>:
      <View style={{gap:8}}><Action title="招待を承認" onPress={()=>respond(a,true)} disabled={busy}/><Action title="招待を辞退" onPress={()=>respond(a,false)} disabled={busy}/></View>}
    </View>;
   })}
   {!albums.length&&<Text style={{color:muted,marginTop:15}}>共有アルバムはまだありません。</Text>}
  </>:<>
   <Action title="‹ 共有アルバム一覧へ" onPress={()=>{setOpened(null);setPick(false);setChosen([])}}/>
   <Text style={{color:white,fontSize:24,fontWeight:'900'}}>{opened.name}</Text>
   <Text style={{color:muted}}>参加者にのみ写真が表示されます。元の写真は削除されません。</Text>
   <Action title="↻ 写真を更新" onPress={()=>run(()=>refreshPhotos(opened.id))} disabled={busy}/>
   <Action title={pick?'写真選択を閉じる':'＋ 自分の写真を共有'} onPress={()=>{setPick(v=>!v);setChosen([])}}/>
   {pick&&<View style={{gap:8,padding:12,borderRadius:12,backgroundColor:panel}}>
    <Text style={{color:white,fontWeight:'700'}}>共有する写真を選択：{chosen.length}枚</Text>
    <Text style={{color:muted,fontSize:12}}>現在読み込み済みの写真から選べます。個人ライブラリから写真が消えることはありません。</Text>
    {pickerLoading&&<View style={{flexDirection:'row',alignItems:'center',gap:10}}><ActivityIndicator color={purple}/><Text style={{color:muted}}>サムネイルを読み込み中…</Text></View>}
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:gridGap}}>{myPhotos.map(p=>{
     const selected=chosen.includes(p.id);
     return <Pressable key={p.id} accessibilityRole="checkbox" accessibilityState={{checked:selected}}
      accessibilityLabel={`写真 ${p.filename} ${selected?'選択済み':'未選択'}`}
      onPress={()=>setChosen(v=>v.includes(p.id)?v.filter(x=>x!==p.id):[...v,p.id])}
      style={{width:tileSize,height:tileSize,borderRadius:10,overflow:'hidden',backgroundColor:'#252D3C',borderWidth:selected?3:1,borderColor:selected?purple:'#30394B'}}>
      {pickerUrls[p.storage_path]?<CachedImage source={{uri:pickerUrls[p.storage_path]}} style={{width:'100%',height:'100%'}} contentFit="cover"/>:
       <View style={{flex:1,alignItems:'center',justifyContent:'center'}}><Text style={{color:muted,fontSize:11}}>画像待機中</Text></View>}
      {selected&&<View style={{position:'absolute',right:5,top:5,width:26,height:26,borderRadius:13,backgroundColor:purple,alignItems:'center',justifyContent:'center'}}><Text style={{color:bg,fontWeight:'900'}}>✓</Text></View>}
     </Pressable>})}</View>
    {!myPhotos.length&&<Text style={{color:muted}}>自分の写真がまだありません。</Text>}
    <Action title={`選んだ${chosen.length}枚を共有する`} onPress={addPhotos} disabled={busy||!chosen.length}/>
   </View>}
   {opened.owner_id===userId&&<View style={{gap:8,padding:12,backgroundColor:panel,borderRadius:12}}>
    <Text style={{color:white,fontWeight:'800'}}>フレンドを招待</Text>
    <Text style={{color:muted,fontSize:12}}>相手は先にVRC Memory Bridgeのアカウントを作成してください（管理者を含め最大10人）。</Text>
    <TextInput style={textInputStyle} placeholder="相手の登録メールアドレス" placeholderTextColor={muted} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail}/>
    <Action title="招待する" onPress={invite} disabled={busy||!email.trim()}/>
    <Text style={{color:white,fontWeight:'800',marginTop:8}}>メンバーのアクセスを解除</Text>
    <TextInput style={textInputStyle} placeholder="解除する人のメールアドレス" placeholderTextColor={muted} autoCapitalize="none" keyboardType="email-address" value={removeEmail} onChangeText={setRemoveEmail}/>
    <Action title="このメンバーを解除" onPress={removeMember} disabled={busy||!removeEmail.trim()}/>
   </View>}
   <Text style={{color:white,fontSize:18,fontWeight:'800',marginTop:10}}>共有写真：{rows.length}枚</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:gridGap}}>{previewRows.map((r,index)=>{
    const p=r.photo!;
    return <Pressable key={r.photo_id} accessibilityRole="button" accessibilityLabel={`写真を開く ${index+1}枚目`}
     onPress={()=>openPreview(index)} style={{width:tileSize,height:tileSize,borderRadius:11,overflow:'hidden',backgroundColor:'#252D3C'}}>
     {urls[p.storage_path]?<CachedImage source={{uri:urls[p.storage_path]}} style={{width:'100%',height:'100%'}} contentFit="cover"/>:
      <View style={{flex:1,alignItems:'center',justifyContent:'center'}}><ActivityIndicator color={purple}/></View>}
    </Pressable>
   })}</View>
   {!rows.length&&<Text style={{color:muted}}>まだ写真がありません。上の「自分の写真を共有」から追加しよう！</Text>}
   {opened.owner_id===userId?<Action title="共有アルバムを削除" onPress={deleteAlbum} disabled={busy}/>:<Action title="共有アルバムから退出" onPress={leaveAlbum} disabled={busy}/>}
  </>}
 </ScrollView>
 <Modal visible={!!preview} animationType="fade" onRequestClose={closePreview}>
  <View style={{flex:1,backgroundColor:bg}}>
   <Animated.View pointerEvents="none" style={{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:bg,opacity:viewerOpacity}}/>
   <SafeAreaView style={{flex:1,backgroundColor:bg}}>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:18,paddingTop:18,paddingBottom:10}}>
     <Pressable onPress={closePreview} accessibilityLabel="一覧に戻る" hitSlop={12}><Text style={{color:purple,fontWeight:'700'}}>✕ 閉じる</Text></Pressable>
     <Text style={{color:muted,fontSize:12}}>{previewIndex+1} / {previewRows.length}</Text>
    </View>
    <Text style={{color:muted,fontSize:11,paddingHorizontal:18,paddingBottom:8}}>←→ 写真を切り替え　↑↓ で一覧へ戻る</Text>
    <Animated.View style={{flex:1,transform:[{translateY:viewerOffsetY}]}}
     {...verticalPan.panHandlers} onTouchStart={onViewerTouchStart} onTouchEnd={onViewerTouchEnd}
     onTouchCancel={()=>{touchRef.current=null}}>
     {preview&&previewRows.length>0&&<FlatList
      data={previewRows} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
      keyExtractor={r=>r.photo_id}
      initialScrollIndex={Math.min(previewIndex,previewRows.length-1)}
      getItemLayout={(_,index)=>({length:screenWidth,offset:screenWidth*index,index})}
      initialNumToRender={2} maxToRenderPerBatch={2} windowSize={3}
      onMomentumScrollEnd={event=>{
       const index=Math.max(0,Math.min(previewRows.length-1,Math.round(event.nativeEvent.contentOffset.x/screenWidth)));
       const next=previewRows[index]?.photo;
       if(next){setPreviewIndex(index);if(next.id!==previewRef.current?.id)setCurrentPreview(next)}
      }}
      renderItem={({item,index})=><View style={{width:screenWidth,flex:1}}>
       <ScrollView style={{flex:1}}
        contentContainerStyle={{flexGrow:1,alignItems:'center',justifyContent:'center'}}
        minimumZoomScale={1} maximumZoomScale={5} bouncesZoom
        alwaysBounceVertical={false} bounces={false} scrollEventThrottle={16}
        onScroll={event=>{const zoom=event.nativeEvent.zoomScale??1;dismissEnabledRef.current=zoom<=1.02}}
        showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>
        {item.photo&&urls[item.photo.storage_path]?<CachedImage
         source={{uri:urls[item.photo.storage_path]}} cachePolicy="memory-disk"
         contentFit="contain" transition={0}
         onLoad={()=>{
          if(item.photo?.id!==previewRef.current?.id||prefetchedRef.current.has(item.photo.id))return;
          prefetchedRef.current.add(item.photo.id);
          const neighbors=previewRows.slice(Math.max(0,index-1),index+2)
           .filter((_,i)=>Math.max(0,index-1)+i!==index)
           .map(r=>r.photo?urls[r.photo.storage_path]:undefined).filter((uri):uri is string=>!!uri);
          if(neighbors.length)CachedImage.prefetch(neighbors,'memory-disk').catch(()=>{});
         }}
         style={{width:screenWidth,height:Math.max(300,screenWidth*1.35)}}/>:
         <ActivityIndicator color={purple}/>}
       </ScrollView>
      </View>}/>
     }
    </Animated.View>
    <View style={{padding:16,paddingBottom:28,flexDirection:'row',justifyContent:'space-between',gap:16}}>
     <Pressable disabled={busy} onPress={savePreview}><Text style={{color:purple,fontWeight:'700'}}>{busy?'保存中…':'↓ 保存'}</Text></Pressable>
     {previewRows[previewIndex]&&(previewRows[previewIndex].added_by===userId||opened?.owner_id===userId)&&
      <Pressable disabled={busy} onPress={()=>{
       const row=previewRows[previewIndex];closePreview();removePhoto(row);
      }}><Text style={{color:'#FF828D',fontWeight:'700'}}>共有から外す</Text></Pressable>}
    </View>
   </SafeAreaView>
  </View>
 </Modal>
 </View>;
}
