import { defineAsyncComponent, defineComponent, h } from 'vue';
import { globalShareState } from '@vben/common-ui';
import { initSetupVbenForm } from '@aitab/ui/form';
import Button from 'ant-design-vue/es/button';

const PrimaryButton = defineComponent({
  inheritAttrs: false,
  setup: (_, {attrs, slots}) => () => h(Button, {...attrs, type:'primary'}, slots),
});

globalShareState.setComponents({
  Input: defineAsyncComponent(() => import('ant-design-vue/es/input')),
  Textarea: defineAsyncComponent(() => import('ant-design-vue/es/input/TextArea')),
  Select: defineAsyncComponent(() => import('ant-design-vue/es/select')),
  Checkbox: defineAsyncComponent(() => import('ant-design-vue/es/checkbox')),
  Button,
  PrimaryButton,
});
initSetupVbenForm();

export { useVbenForm } from '@aitab/ui/form';
