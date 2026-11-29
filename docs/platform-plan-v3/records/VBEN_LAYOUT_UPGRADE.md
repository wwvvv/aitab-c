# Vben 布局升级补丁

本地提交 `813921d` 将 Creator 首页用不到的布局组件移出静态依赖。升级 Vben 时核对以下两个文件，以便在上游仍使用静态导入时重新应用这部分差异。

| 文件 | 补丁 |
|---|---|
| `source/admin/packages/effects/layouts/src/basic/header/header.vue` | 从 Vue 导入 `defineAsyncComponent`。从 `../../widgets` 的静态导入中移除 `LockScreenModal` 和 `PreferencesButton`，分别动态导入 `../../widgets/lock-screen/lock-screen-modal.vue`、`../../widgets/preferences/preferences-button.vue`。保留现有控件显示条件及锁屏弹窗的事件与 API 连接。 |
| `source/admin/packages/effects/layouts/src/basic/layout.vue` | 从 Vue 导入 `defineAsyncComponent`。将 `Breadcrumb` 改为从 `../widgets/breadcrumb.vue` 直接导入。`CheckUpdates` 用 `defineAsyncComponent` 动态导入 `../widgets/check-updates` 的同名导出，`Preferences` 动态导入 `../widgets/preferences/preferences.vue` 的默认导出。保留模板中的偏好设置条件。 |

查看原补丁。

```sh
git show 813921d -- source/admin/packages/effects/layouts/src/basic/header/header.vue source/admin/packages/effects/layouts/src/basic/layout.vue
```

升级后的复核覆盖 Creator 和 Dashboard 构建、Creator 登录后首页的浏览器请求，以及启用了对应选项时的锁屏、偏好设置和更新检查。首页关闭这些选项时，检查相应模块未被下载。
