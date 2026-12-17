<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { NButton, NCard, NForm, NFormItem, NInput } from 'naive-ui';
import { useAuthStore } from '@/stores/auth';
import { message } from '@/services/notify';

const router = useRouter();
const auth = useAuthStore();

const username = ref('admin');
const password = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const setupMode = ref(false);
const loading = ref(false);

function submitLogin() {
  if (!username.value || !password.value) {
    message.warning('请输入用户名和密码');
    return;
  }
  loading.value = true;
  const result = auth.login(username.value, password.value);
  loading.value = false;
  if (!result.ok) {
    message.error(result.error ?? '登录失败');
    return;
  }
  if (result.needSetup) {
    setupMode.value = true;
    message.info('首次登录，请设置新密码');
    return;
  }
  message.success('登录成功');
  void router.replace({ name: 'home' });
}

function submitSetup() {
  if (newPassword.value !== confirmPassword.value) {
    message.error('两次输入的密码不一致');
    return;
  }
  const result = auth.setupPassword(newPassword.value);
  if (!result.ok) {
    message.error(result.error ?? '密码设置失败');
    return;
  }
  message.success('密码设置成功');
  void router.replace({ name: 'home' });
}
</script>

<template>
  <div class="login-root">
    <n-card class="login-card" :bordered="false">
      <div class="login-title">场景搭建编辑器</div>
      <div class="login-subtitle">{{ setupMode ? '设置新密码' : '登录' }}</div>

      <n-form v-if="!setupMode" @keyup.enter="submitLogin">
        <n-form-item label="用户名">
          <n-input v-model:value="username" placeholder="admin" />
        </n-form-item>
        <n-form-item label="密码">
          <n-input
            v-model:value="password"
            type="password"
            show-password-on="click"
            placeholder="默认 123456"
          />
        </n-form-item>
        <n-button type="primary" block :loading="loading" @click="submitLogin">登录</n-button>
      </n-form>

      <n-form v-else @keyup.enter="submitSetup">
        <n-form-item label="新密码">
          <n-input v-model:value="newPassword" type="password" show-password-on="click" placeholder="至少 6 位" />
        </n-form-item>
        <n-form-item label="确认密码">
          <n-input v-model:value="confirmPassword" type="password" show-password-on="click" placeholder="再次输入" />
        </n-form-item>
        <n-button type="primary" block @click="submitSetup">保存并进入</n-button>
      </n-form>
    </n-card>
  </div>
</template>

<style scoped>
.login-root {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  background: radial-gradient(1200px 600px at 50% 20%, #1d2333, #101014);
}

.login-card {
  width: 360px;
  padding: 24px 16px;
  background: #18181c;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.45);
}

.login-title {
  font-size: 22px;
  font-weight: 600;
  text-align: center;
}

.login-subtitle {
  margin: 8px 0 24px;
  font-size: 13px;
  text-align: center;
  color: #8f8f9a;
}
</style>