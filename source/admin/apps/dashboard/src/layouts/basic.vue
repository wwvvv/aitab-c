<script setup lang="ts">
import {BasicLayout} from '@vben/layouts';
import {session} from '../session';
</script><template><BasicLayout><template #user-dropdown>{{session?.actor.username}}</template></BasicLayout></template>
