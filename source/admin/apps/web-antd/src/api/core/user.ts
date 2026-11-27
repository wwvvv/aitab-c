import type {UserInfo} from '@vben/types';
import {adminSession} from '../ddli';
export async function getUserInfoApi():Promise<UserInfo>{const {user}=await adminSession();return {userId:user.userId,username:user.username,realName:user.nickname||user.username,avatar:'',desc:'AiTab 管理员',homePath:'/users',roles:['admin'],token:'ddli-cookie-session'};}
