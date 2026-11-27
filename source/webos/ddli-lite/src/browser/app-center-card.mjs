// App Center component card with carousel slider showcase.
// MIT License, Copyright 2026 Amit Pathak; see ../../vendor/dalios/LICENSE.
import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {J as ElCarousel, I as ElCarouselItem} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {appCenterCatalogState,loadAppCenterCatalog} from '/ddli.cn/app-center-catalog-store.mjs';
import {buildAppCenterItems,itemCoverGradient,visibleCover} from '/ddli.cn/app-center-listing.mjs';
import {appCenterThemeCss} from '/ddli.cn/app-center-theme.mjs';
import DesktopIcon from '/ddli.cn/desktop-icon.mjs';



const carouselStyle = appCenterThemeCss+`
.ddli-app-center-card { font-family:var(--ddli-app-font); --ac-cover-shade:linear-gradient(to bottom,transparent,color-mix(in srgb,var(--ac-panel) 90%,transparent) 64%,var(--ac-panel)); --ac-cover-chip:color-mix(in srgb,var(--ac-panel) 90%,transparent); }
.ddli-app-center-card .el-carousel { width: 100%; height: 100%; }
.ddli-app-center-card .el-carousel__container { width: 100%; height: 100%; }
.ddli-app-center-card .el-carousel__indicators--horizontal { bottom: 6px; }
.ddli-app-center-card .el-carousel__indicator--horizontal { padding: 3px 2px; }
.ddli-app-center-card .el-carousel__button { width:6px; height:3px; border-radius:2px; background:var(--ac-muted); opacity:.65; transition:width .3s; }
.ddli-app-center-card .is-active .el-carousel__button { width: 14px; background: var(--ac-primary); opacity: 1; }
@media(prefers-reduced-motion:reduce) { .ddli-app-center-card .el-carousel__item, .ddli-app-center-card .el-carousel__button { transition:none !important; animation:none !important; } }
`;

export default {
  name: 'AppCenterCard',
  props: { size: String, data: {type:Object,default:()=>({})} },
  data() {
    return {
      failedImages: {}, coverColors: {}, reducedMotion: false
    };
  },
  mounted() {
    loadAppCenterCatalog().catch(()=>{});
    this.motionQuery=window.matchMedia('(prefers-reduced-motion: reduce)');
    this.motionListener=event=>{this.reducedMotion=event.matches;};
    this.reducedMotion=this.motionQuery.matches;
    this.motionQuery.addEventListener('change',this.motionListener);
  },
  beforeUnmount() { this.motionQuery?.removeEventListener('change',this.motionListener); },
  methods: {
    handleImgError(url) {
      this.failedImages[url] = true;
    },
    featuredIcon(app) {
      return app.icon && !this.failedImages[app.icon]
        ? h('img', {src:app.icon,alt:'',onError:()=>this.handleImgError(app.icon),style:{width:'100%',height:'100%',objectFit:'contain'}})
        : h('span', {style:{display:'flex',width:'100%',height:'100%',alignItems:'center',justifyContent:'center',background:'var(--ac-primary)',color:'#fff'}}, app.name.charAt(0));
    },
  },
  render() {
    const s = this.size || '2x2';
    const featuredApps = buildAppCenterItems({widgets:appCenterCatalogState.widgets}).filter(app => app.featured).slice(0,3).map(app => ({...app,id:app.key}));

    // 1x1 / mini: 纯图标模式，与原生网址图标一致充满整个 .app-item-icon 容器（自带主题圆角与内阴影）
    if (s === '1x1' || s === 'mini') {
      return h(DesktopIcon,{size:s,data:{...this.data,component:'appcenter'}});
    }

    // 1x2: 紧凑轮播横条
    if (s === '1x2') {
      return h('div', {
        class: 'ddli-app-center-card ddli-app-center-1x2',
        style: {
          position: 'relative',
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          borderRadius: '16px',
          overflow: 'hidden',
          background: 'var(--ac-panel)',
          color: 'var(--ac-text)',
          border: '1px solid var(--ac-primary-line)',
          boxShadow: 'var(--ac-shadow)'
        }
      }, [
        h('style', null, carouselStyle),
        h(ElCarousel, {
          autoplay: !this.reducedMotion,
          interval: 4000,
          indicatorPosition: 'none',
          arrow: 'never',
          height: '100%'
        }, {
          default: () => featuredApps.map(app => h(ElCarouselItem, { key: app.id }, {
            default: () => h('div', {
              style: {
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 10px',
                boxSizing: 'border-box'
              }
            }, [
              h('div', {
                style: {
                  width: '32px',
                  height: '32px',
                  flexShrink: 0,
                  borderRadius: '8px',
                  overflow: 'hidden',
                  boxShadow: '0 4px 10px rgba(0,0,0,0.5)'
                }
              }, [this.featuredIcon(app)]),
              h('div', { style: { minWidth: 0, flex: 1 } }, [
                h('div', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, [
                  h('strong', {
                    style: {
                      fontSize: '12px',
                      fontWeight: '700',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }
                  }, app.name)
                ]),
                h('span', {
                  style: {
                    display: 'block',
                    fontSize: '10px',
                    color: 'var(--ac-muted)',
                    marginTop: '1px',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }
                }, `App Center · ${(app.tags || []).slice(0, 2).join(' · ')}`)
              ])
            ])
          }))
        })
      ]);
    }

    // 2x1: 垂直卡片
    if (s === '2x1') {
      return h('div', {
        class: 'ddli-app-center-card ddli-app-center-2x1',
        style: {
          position: 'relative',
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          borderRadius: '16px',
          overflow: 'hidden',
          background: 'var(--ac-panel)',
          color: 'var(--ac-text)',
          border: '1px solid var(--ac-primary-line)',
          boxShadow: 'var(--ac-shadow)'
        }
      }, [
        h('style', null, carouselStyle),
        h(ElCarousel, {
          autoplay: !this.reducedMotion,
          interval: 4500,
          indicatorPosition: 'none',
          arrow: 'never',
          height: '100%'
        }, {
          default: () => featuredApps.map(app => h(ElCarouselItem, { key: app.id }, {
            default: () => h('div', {
              style: {
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: '10px 8px',
                boxSizing: 'border-box'
              }
            }, [
              h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' } }, [
                h('span', { style: { fontSize: '10px', color: 'var(--ac-muted)' } }, '更多')
              ]),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
                h('div', {
                  style: {
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    overflow: 'hidden',
                    flexShrink: 0
                  }
                }, [this.featuredIcon(app)]),
                h('div', { style: { minWidth: 0, flex: 1 } }, [
                  h('strong', {
                    style: {
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: '600',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }
                  }, app.name),
                  h('span', {
                    style: {
                      display: 'block',
                      fontSize: '9.5px',
                      color: 'var(--ac-muted)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }
                  }, '添加应用')
                ])
              ])
            ])
          }))
        })
      ]);
    }

    // 2x4: 宽屏看板轮播幻灯片 (全幅封面幻灯片 + 顶部“更多” + 底部“添加应用”)
    if (s === '2x4') {
      return h('div', {
        class: 'ddli-app-center-card ddli-app-center-2x4',
        style: {
          position: 'relative',
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          borderRadius: '18px',
          overflow: 'hidden',
          background: 'var(--ac-panel)',
          color: 'var(--ac-text)',
          border: '1px solid var(--ac-primary-line)',
          boxShadow: 'var(--ac-shadow)'
        }
      }, [
        h('style', null, carouselStyle),

        // 右上角“更多”胶囊 (点击打开应用中心)
        h('div', {
          style: {
            position: 'absolute',
            top: '10px',
            right: '12px',
            zIndex: 10,
            padding: '3px 10px',
            borderRadius: '999px',
            background: 'var(--ac-cover-chip)',
            backdropFilter: 'blur(10px)',
            border: '1px solid var(--ac-line)',
            fontSize: '11px',
            color: 'var(--ac-text)',
            fontWeight: '600',
            cursor: 'pointer'
          }
        }, '更多'),

        // 主轮播幻灯片
        h(ElCarousel, {
          autoplay: !this.reducedMotion,
          interval: 5000,
          arrow: 'hover',
          height: '100%'
        }, {
          default: () => featuredApps.map(app => {
            const hasCover = visibleCover(app,this.failedImages);
            return h(ElCarouselItem, { key: app.id }, {
              default: () => h('div', {
                style: {
                  background: itemCoverGradient(this,app.icon),
                  position: 'relative',
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'flex-end',
                  padding: '12px 14px',
                  boxSizing: 'border-box'
                }
              }, [
                // 封面大图背景
                hasCover ? h('img', {
                  key: hasCover,
                  src: hasCover,
                  alt: '',
                  onError: () => this.handleImgError(hasCover),
                  style: {
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover'
                  }
                }) : null,

                // 遮罩渐变
                h('div', {
                  style: {
                    position: 'absolute',
                    inset: 0,
                    background: 'var(--ac-cover-shade)'
                  }
                }),

                // 底部应用信息与“添加应用”操作
                h('div', {
                  style: {
                    position: 'relative',
                    zIndex: 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    gap: '12px',
                    paddingBottom: '4px'
                  }
                }, [
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 } }, [
                    h('div', {
                      style: {
                        width: '38px',
                        height: '38px',
                        borderRadius: '10px',
                        overflow: 'hidden',
                        flexShrink: 0,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.5)'
                      }
                    }, [this.featuredIcon(app)]),
                    h('div', { style: { minWidth: 0, flex: 1 } }, [
                      h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
                        h('strong', {
                          style: {
                            fontSize: '13.5px',
                            fontWeight: '700',
                            color: 'var(--ac-text)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }
                        }, app.name)
                      ]),
                      h('p', {
                        style: {
                          fontSize: '10.5px',
                          color: 'var(--ac-muted)',
                          margin: '2px 0 0',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }
                      }, (app.description || '').replace(/\*\*|##|\*|`/g, '').split('\n')[0])
                    ])
                  ]),

                  // 右下角“添加应用”操作按钮
                  h('span', {
                    style: {
                      fontSize: '11px',
                      color: '#fff',
                      fontWeight: '600',
                      flexShrink: 0,
                      background: 'var(--ac-primary)',
                      padding: '4px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--ac-primary-line)',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.2)'
                    }
                  }, '添加应用')
                ])
              ])
            });
          })
        })
      ]);
    }

    // 2x2 (默认中方卡): 应用展示幻灯片轮播卡片
    return h('div', {
      class: 'ddli-app-center-card ddli-app-center-2x2',
      style: {
        position: 'relative',
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        borderRadius: '16px',
        overflow: 'hidden',
        background: 'var(--ac-panel)',
        color: 'var(--ac-text)',
        border: '1px solid var(--ac-primary-line)',
        boxShadow: 'var(--ac-shadow)'
      }
    }, [
      h('style', null, carouselStyle),

      // 顶部悬浮 Header: 仅保留右上角“更多”胶囊
      h('div', {
        style: {
          position: 'absolute',
          top: '8px',
          right: '8px',
          zIndex: 10
        }
      }, [
        h('span', {
          style: {
            fontSize: '9.5px',
            fontWeight: '600',
            padding: '2px 8px',
            borderRadius: '999px',
            background: 'var(--ac-cover-chip)',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--ac-line)',
            color: 'var(--ac-text)',
            cursor: 'pointer'
          }
        }, '更多')
      ]),

      // 幻灯片主体
      h(ElCarousel, {
        autoplay: !this.reducedMotion,
        interval: 4500,
        arrow: 'never',
        height: '100%'
      }, {
        default: () => featuredApps.map(app => {
          const hasCover = visibleCover(app,this.failedImages);
          return h(ElCarouselItem, { key: app.id }, {
            default: () => h('div', {
              style: {
                background: itemCoverGradient(this,app.icon),
                position: 'relative',
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-end',
                padding: '0 8px 18px',
                boxSizing: 'border-box'
              }
            }, [
              // 封面背景
              hasCover ? h('img', {
                key: hasCover,
                src: hasCover,
                alt: '',
                onError: () => this.handleImgError(hasCover),
                style: {
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover'
                }
              }) : null,

              // 遮罩渐变
              h('div', {
                style: {
                  position: 'absolute',
                  inset: 0,
                  background: 'var(--ac-cover-shade)'
                }
              }),

              // 底部内容与右侧“添加应用”操作
              h('div', {
                style: {
                  position: 'relative',
                  zIndex: 2,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px'
                }
              }, [
                h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 } }, [
                  h('div', {
                    style: {
                      width: '26px',
                      height: '26px',
                      borderRadius: '7px',
                      overflow: 'hidden',
                      flexShrink: 0,
                      boxShadow: '0 4px 8px rgba(0,0,0,0.5)'
                    }
                  }, [this.featuredIcon(app)]),
                  h('div', { style: { minWidth: 0, flex: 1 } }, [
                    h('strong', {
                      style: {
                        display: 'block',
                        fontSize: '11px',
                        fontWeight: '700',
                        color: 'var(--ac-text)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }
                    }, app.name),
                    h('span', {
                      style: {
                        display: 'block',
                        fontSize: '8.5px',
                        color: 'var(--ac-muted)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }
                    }, (app.tags || []).slice(0, 2).join(' · ') || 'App Center')
                  ])
                ]),
                h('span', {
                  style: {
                    fontSize: '9.5px',
                    fontWeight: '600',
                    color: '#fff',
                    padding: '2px 6px',
                    borderRadius: '6px',
                    background: 'var(--ac-primary)',
                    border: '1px solid var(--ac-primary-line)',
                    flexShrink: 0
                  }
                }, '添加应用')
              ])
            ])
          });
        })
      })
    ]);
  }
};
