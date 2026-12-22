// 登录页的表单与提交前的检查；整套流程（发请求、成功后回到来处）在 workbench.test.mjs。
import test from 'node:test';
import assert from 'node:assert/strict';
import { enterMarkup, enterProblem } from '../enter-view.js';

test('what is wrong is said in the order you fill the form', () => {
  assert.match(enterProblem({ email: '', password: '' }), /还没写邮箱/);
  assert.match(enterProblem({ email: 'a@edu', password: 'secret123' }), /不完整/);
  assert.match(enterProblem({ email: 'a b@edu.cn', password: 'secret123' }), /不完整/);
  assert.match(enterProblem({ email: 'a@edu.cn', password: '' }), /还没写密码/);
  assert.match(enterProblem({ email: 'a@edu.cn', password: '12345' }), /至少 6 位/);
  assert.equal(enterProblem({ email: 'a@edu.cn', password: '123456' }), '');
});

test('the form: password managers can tell 登录 from 注册, typed text is escaped, a password is never written back', () => {
  const login = enterMarkup();
  assert.match(login, /name="password" autocomplete="current-password"/);
  assert.match(login, /name="email"[^>]*autocomplete="username"/);
  assert.doesNotMatch(login, /display_name/);
  assert.match(login, /href="#\/today"[^>]*>先不登录/, 'signing in stays optional');
  const register = enterMarkup({ mode: 'register', email: '"><script>', name: '<i>墨', error: '<b>坏了' });
  assert.match(register, /autocomplete="new-password"/);
  assert.doesNotMatch(register, /<script>|<i>墨|<b>坏了/);
  assert.match(register, /role="alert">&lt;b&gt;坏了/);
  assert.doesNotMatch(register.match(/<input[^>]*name="password"[^>]*>/)[0], /value=/);
  assert.match(enterMarkup({ busy: true }), /class="en-go" disabled>正在登录/);
});
