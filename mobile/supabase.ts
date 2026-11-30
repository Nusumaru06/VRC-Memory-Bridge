import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {createClient} from '@supabase/supabase-js';
const url=process.env.EXPO_PUBLIC_SUPABASE_URL;
const key=process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if(!url || !key) throw new Error('.env にSupabaseのURLと公開キーを設定してください');
export const supabase=createClient(url,key,{auth:{storage:AsyncStorage,autoRefreshToken:true,persistSession:true,detectSessionInUrl:false}});
export type Photo={id:string;owner_id:string;storage_path:string;filename:string;created_at:string;captured_at:string|null;favorite:boolean};
export type Album={id:string;owner_id:string;name:string;created_at:string};
