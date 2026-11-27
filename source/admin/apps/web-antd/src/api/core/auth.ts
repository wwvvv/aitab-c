import {ddli,adminSession} from '../ddli';
export namespace AuthApi {export interface LoginParams{username?:string;password?:string;}export interface LoginResult{accessToken:string;}export interface ChangePasswordParams{currentPassword:string;newPassword:string;}}
export async function loginApi(data:AuthApi.LoginParams){await ddli('/dtab/auth/login','POST',{username:data.username,password:data.password});await adminSession();return {accessToken:'ddli-cookie-session'};}
export async function refreshTokenApi(){await adminSession();return {data:'ddli-cookie-session',status:200};}
export async function logoutApi(){return ddli('/dtab/auth/logout','POST',{});}
export async function changePasswordApi(data:AuthApi.ChangePasswordParams){return ddli<{authenticated:false}>('/dtab/auth/password','POST',{currentPassword:data.currentPassword,newPassword:data.newPassword});}
export async function getAccessCodesApi(){await adminSession();return ['ddli:admin'];}
