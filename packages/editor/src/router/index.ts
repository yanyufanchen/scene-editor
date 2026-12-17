import { createRouter, createWebHashHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import LoginView from '@/views/LoginView.vue';
import HomeView from '@/views/HomeView.vue';
import EditorView from '@/views/EditorView.vue';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/home' },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/home', name: 'home', component: HomeView },
    { path: '/editor', name: 'editor', component: EditorView },
  ],
});

router.beforeEach((to) => {
  const auth = useAuthStore();
  if (to.name !== 'login' && !auth.authed) {
    return { name: 'login' };
  }
  if (to.name === 'login' && auth.authed) {
    return { name: 'home' };
  }
  return true;
});