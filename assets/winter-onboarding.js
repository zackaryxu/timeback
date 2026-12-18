'use strict';

const byId = id => document.getElementById(id);
const steps = [...document.querySelectorAll('[data-step]')];
const progress = byId('progress');
const params = new URLSearchParams(location.search);
const demo = params.get('demo') === '1' || (location.protocol === 'file:' && !params.has('test'));
const test = params.get('test') === '1';
const localhost = ['localhost', '127.0.0.1'].includes(location.hostname);
const configuredApi = document.querySelector('meta[name="chapter-api"]').content.trim().replace(/\/$/, '');
const configuredVideo = document.querySelector('meta[name="winter-training-video"]').content.trim();
const configuredCaptions = document.querySelector('meta[name="winter-training-captions"]').content.trim();
const configuredKit = document.querySelector('meta[name="kit-url"]').content.trim();
const joinKey = new URLSearchParams(location.hash.slice(1)).get('join');
const apiBase = localhost ? '/api/chapters' : configuredApi;
const api = apiBase + (test ? '/test' : '') + '/winter';
const invitationStorageKey = 'timeback-winter-invitation';
const leadName = byId('lead-name');
const city = byId('city');
const school = byId('school');
const trainingContinue = byId('training-continue');
const trainingFeedback = byId('training-feedback');
const country = byId('country');
const chapterName = byId('chapter-name');
const email = byId('email');
const code = byId('email-code');
const photoFile = byId('photo-file');
const photoPreview = byId('photo-preview');
const photoPlaceholder = byId('photo-placeholder');
const photoAction = byId('photo-action');
const photoFeedback = byId('photo-feedback');
const resendCode = byId('resend-code');
let invitation = '';
let verifiedEmail = '';
let currentStep = 0;
let chapterNameEdited = false;
let photoUrl = '';
let photoData = '';
let photoRevision = 0;
let trainingCompleted = false;
let sending = false;
let busyStep = null;
let resendTimer = null;

function feedback(element, message) {
  element.textContent = message;
}

function openStep(index, focus = true) {
  currentStep = index;
  steps.forEach((step, stepIndex) => { step.hidden = stepIndex !== index; });
  progress.hidden = false;
  progress.max = steps.length - 1;
  progress.value = index;
  if (steps[index].id === 'setup' && !chapterNameEdited) {
    chapterName.value = 'TimeBack in ' + city.value.trim();
  }
  if (steps[index].id === 'review') prepareReview();
  if (focus) {
    window.scrollTo(0, 0);
    steps[index].querySelector('h1').focus({ preventScroll: true });
  }
}

function locationText() {
  return [school.value.trim(), city.value.trim(), country.value.trim()].filter(Boolean).join(', ');
}

function prepareReview() {
  byId('review-chapter').textContent = chapterName.value.trim();
  byId('review-location').textContent = locationText();
  byId('review-description').textContent = byId('profile-description').value.trim();
  byId('review-lead').textContent = leadName.value.trim();
  const image = byId('review-photo');
  image.hidden = !photoData;
  if (image.hidden) image.removeAttribute('src');
  else image.src = photoUrl;
  const initials = byId('review-initials');
  initials.hidden = !image.hidden;
  initials.textContent = leadName.value.trim().split(/\s+/, 2).map(part => [...part][0]).join('').toUpperCase();
}

function releasePhoto() {
  photoRevision++;
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = '';
  photoData = '';
  photoPreview.removeAttribute('src');
  photoPreview.hidden = true;
  photoPlaceholder.hidden = false;
  photoAction.textContent = 'Upload a profile photo';
}

function mountTrainingVideo(container, url, captions) {
  const video = document.createElement('video');
  if (captions && new URL(captions, location.href).origin !== location.origin) video.crossOrigin = 'anonymous';
  video.src = url;
  video.controls = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.setAttribute('aria-label', 'TimeBack chapter leader training');
  if (captions) {
    const track = document.createElement('track');
    track.kind = 'captions';
    track.srclang = 'en';
    track.label = 'English';
    track.src = captions;
    track.default = true;
    video.append(track);
  }
  if (!demo && !test) {
    trainingContinue.disabled = true;
    video.addEventListener('ended', () => {
      trainingContinue.disabled = false;
      feedback(trainingFeedback, '');
    }, {once: true});
    video.addEventListener('error', () => {
      if (trainingContinue.disabled) feedback(trainingFeedback, 'The video couldn’t load. Refresh to try again.');
    }, {once: true});
  }
  container.replaceChildren(video);
  return video;
}

function renderTraining() {
  const container = byId('training-video');
  if (demo && localhost) {
    const video = mountTrainingVideo(container, './training-opener.mp4', './training-opener.vtt');
    video.setAttribute('aria-label', 'TimeBack training opener preview');
    video.addEventListener('error', () => { container.textContent = 'Training video preview'; }, {once:true});
    return true;
  }
  if (demo || test) {
    container.textContent = 'Training video preview';
    return true;
  }
  let url;
  try { url = new URL(configuredVideo); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  if (/\.(mp4|webm)$/i.test(url.pathname)) {
    let captions;
    try {
      const candidate = new URL(configuredCaptions);
      if (candidate.protocol === 'https:' && !candidate.username && !candidate.password) captions = candidate.href;
    } catch { /* Captions may be embedded in the supplied source. */ }
    const video = mountTrainingVideo(container, url.href, captions);
    if (document.querySelector('.training-guide')) {
      video.setAttribute('aria-label', 'Introduction to TimeBack');
      video.addEventListener('error', () => { container.hidden = true; }, {once: true});
    }
    return true;
  }
  const frame = document.createElement('iframe');
  frame.loading = 'lazy';
  frame.src = url.href;
  frame.title = 'TimeBack chapter leader training';
  frame.allow = 'autoplay; fullscreen; picture-in-picture';
  frame.referrerPolicy = 'no-referrer';
  container.replaceChildren(frame);
  return true;
}

async function request(path, method, payload, bearer) {
  const response = await fetch(api + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + bearer,
      ...(payload ? {'Content-Type': 'application/json'} : {})
    },
    ...(payload ? {body: JSON.stringify(payload)} : {}),
    cache: 'no-store',
    referrerPolicy: 'no-referrer'
  });
  let result;
  try { result = await response.json(); } catch { throw Error('The connection was interrupted. Try again.'); }
  if (!response.ok) {
    const error = new Error(result.error || 'TimeBack could not complete this step. Try again.');
    error.code = result.code;
    throw error;
  }
  return result;
}

function busy(isBusy) {
  sending = isBusy;
  if (isBusy) busyStep = steps[currentStep];
  const step = busyStep || steps[currentStep];
  step.querySelectorAll('button, input').forEach(control => {
    control.disabled = isBusy || (control === resendCode && resendTimer !== null);
  });
  if (!isBusy) busyStep = null;
}

function cooldown(seconds) {
  clearTimeout(resendTimer);
  resendCode.disabled = true;
  resendTimer = setTimeout(() => {
    resendTimer = null;
    resendCode.disabled = sending;
  }, seconds * 1000);
}

function currentAddress(address) {
  if (email.value.trim().toLowerCase() !== address) throw Error('Your email changed. Continue again with the new address.');
}

function resetVerification(newInvitation) {
  verifiedEmail = '';
  code.value = '';
  code.required = false;
  byId('email-verify').hidden = true;
  clearTimeout(resendTimer);
  resendTimer = null;
  resendCode.disabled = false;
  if (newInvitation) {
    invitation = '';
    email.dataset.pendingAddress = '';
    try { sessionStorage.removeItem(invitationStorageKey); } catch { /* Browser storage is optional. */ }
  }
}

function recoverVerification(error) {
  if (error.code === 'invitation_expired' || error.code === 'invalid_winter_invitation') {
    resetVerification(true);
    return 'Your setup session expired. Continue to request a new code.';
  }
  if (error.code === 'email_verification_required') {
    resetVerification(false);
    return 'Your email verification expired. Continue to request a new code.';
  }
  return '';
}

async function sendCode(address) {
  const sent = await request('/email-code', 'POST', {email: address}, invitation);
  currentAddress(address);
  const delivered = ['sent', 'sending', 'unknown', 'test-only'].includes(sent.status);
  if (!delivered) {
    feedback(byId('email-status'), 'The verification code could not be sent. Try again shortly.');
    return false;
  }
  try {
    sessionStorage.setItem(invitationStorageKey, JSON.stringify({joinKey, invitation, address}));
  } catch { /* Browser storage is optional. */ }
  code.value = '';
  code.required = true;
  byId('email-verify').hidden = false;
  feedback(byId('email-status'), sent.status === 'test-only'
    ? 'Test code: ' + sent.testCode
    : sent.status === 'sent'
      ? 'Enter the code sent to your email.'
      : 'Email delivery is being checked. Check for a code before trying again.');
  cooldown(sent.retryAfter || 60);
  return true;
}

async function verifyEmail() {
  const address = email.value.trim().toLowerCase();
  if (verifiedEmail === address) return true;
  if (email.dataset.pendingAddress !== address) {
    const started = await request('/start', 'POST', {email: address}, joinKey);
    currentAddress(address);
    invitation = started.invitation;
    if (!invitation) throw Error('Could not start email verification.');
    email.dataset.pendingAddress = address;
    await sendCode(address);
    return false;
  }
  if (byId('email-verify').hidden) {
    await sendCode(address);
    return false;
  }
  if (!code.checkValidity()) {
    code.reportValidity();
    return false;
  }
  await request('/verify-email', 'POST', {email: address, code: code.value.trim()}, invitation);
  currentAddress(address);
  verifiedEmail = address;
  feedback(byId('email-status'), 'Email verified.');
  return true;
}

function safeLink(id, value) {
  const link = byId(id);
  link.hidden = true;
  if (!value) return;
  let url;
  try { url = new URL(value, location.origin); } catch { return; }
  if (url.protocol !== 'https:' && !(localhost && url.origin === location.origin)) return;
  link.href = url.href;
  link.hidden = false;
}

function showReceipt(result) {
  if (!result.claimed || result.chapter?.status !== 'official') throw Error('Chapter setup has not completed.');
  byId('done-sub').textContent = result.chapter.name;
  safeLink('intro-slides', result.kitUrl || configuredKit);
  safeLink('chapter-page', result.publication?.status === 'published' ? result.chapterUrl : null);
  const status = result.ownerLinkEmailStatus;
  const profileStatus = result.recognitionEmailStatus;
  let message;
  if (test || result.publication?.status === 'test-only') {
    message = 'Test setup only. No email was sent.';
  } else if (status === 'sent') {
    message = 'Your private chapter management link was sent to your email.';
  } else if (status === 'unknown' || status === 'sending') {
    message = 'Your private chapter management email is being checked. Do not repeat setup.';
  } else if (status === 'pending') {
    message = 'Your chapter is recorded. Your private chapter management email is queued.';
  } else if (status === 'failed' || status === 'disabled' || status === 'cancelled' || status === 'held') {
    message = 'Your chapter is recorded. Email delivery needs attention from TimeBack.';
  } else {
    message = 'Your chapter is recorded. Email delivery status is unavailable.';
  }
  if (profileStatus === 'sent') message += ' Your profile editing link was also sent.';
  feedback(byId('email-confirmation'), message);
  openStep(steps.length - 1);
}

async function confirmChapter() {
  if (sending) return;
  busy(true);
  feedback(byId('submit-status'), '');
  try {
    if (demo) {
      showReceipt({
        claimed: true,
        chapter: {name: chapterName.value.trim(), status: 'official'},
        publication: {status: 'test-only'},
        ownerLinkEmailStatus: 'disabled',
        recognitionEmailStatus: 'disabled'
      });
      feedback(byId('email-confirmation'), '');
      byId('demo-note').hidden = false;
      return;
    }
    const payload = {
      name: leadName.value.trim(),
      city: city.value.trim(),
      school: school.value.trim(),
      country: country.value.trim(),
      email: email.value.trim().toLowerCase(),
      chapter: chapterName.value.trim(),
      activityResponse: byId('activity-response').value.trim(),
      description: byId('profile-description').value.trim(),
      trainingCompleted,
      roleAccepted: byId('role-consent').checked,
      listingConsent: byId('listing-consent').checked,
      emailConsent: byId('email-consent').checked,
      ...(photoData ? {photo: photoData} : {})
    };
    const result = await request('/confirm', 'POST', payload, invitation);
    showReceipt(result);
  } catch (error) {
    const retryMessage = recoverVerification(error);
    if (retryMessage) {
      feedback(byId('email-status'), retryMessage);
      openStep(steps.indexOf(byId('setup')));
    } else {
      feedback(byId('submit-status'), error.message);
    }
  } finally {
    busy(false);
  }
}

function seedDemo() {
  leadName.value = 'Morgan Lee';
  city.value = 'San Mateo';
  school.value = 'San Mateo High School';
  country.value = 'United States';
  email.value = 'morgan@example.com';
  byId('activity-response').value = 'I’d like to run short workshops where students try a planning method they can use right away. At my school, I’d use examples from exam weeks and after-school activities. I’d ask students what makes their schedules hard to manage and use their feedback to shape future meetings.';
  byId('profile-description').value = 'Our chapter helps students make time for school, activities, and rest. At San Mateo High School, we’ll run practical workshops on planning busy weeks and staying focused.';
}

chapterName.addEventListener('input', () => { chapterNameEdited = true; });
email.addEventListener('input', () => {
  if (email.value.trim().toLowerCase() === email.dataset.pendingAddress) return;
  resetVerification(true);
  feedback(byId('email-status'), '');
});
resendCode.addEventListener('click', async () => {
  if (sending || !invitation || email.dataset.pendingAddress !== email.value.trim().toLowerCase()) return;
  busy(true);
  try {
    await sendCode(email.value.trim().toLowerCase());
  } catch (error) {
    feedback(byId('email-status'), recoverVerification(error) || error.message);
  } finally {
    busy(false);
  }
});
document.querySelectorAll('[data-back]').forEach(button => {
  button.addEventListener('click', () => openStep(currentStep - 1));
});
byId('skip-photo').addEventListener('click', () => {
  photoFile.value = '';
  releasePhoto();
  feedback(photoFeedback, '');
  openStep(currentStep + 1);
});
photoFile.addEventListener('change', async () => {
  releasePhoto();
  const revision = photoRevision;
  const file = photoFile.files[0];
  feedback(photoFeedback, '');
  if (!file) return;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .82));
    if (!blob || blob.size > 512 * 1024) throw Error('Choose a smaller photo.');
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    if (revision !== photoRevision) return;
    photoData = data.split(',')[1];
    photoUrl = URL.createObjectURL(blob);
    photoPreview.src = photoUrl;
    photoPreview.hidden = false;
    photoPlaceholder.hidden = true;
    photoAction.textContent = 'Change photo';
  } catch (error) {
    if (revision !== photoRevision) return;
    photoFile.value = '';
    feedback(photoFeedback, error.message === 'Choose a smaller photo.' ? error.message : 'Choose a valid image file.');
  }
});
document.querySelectorAll('form[data-step]').forEach(form => {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    if (form.id === 'start') [leadName, city, school, country].forEach(field => { field.value = field.value.trim(); });
    if (!form.reportValidity()) return;
    if (form.id === 'setup') {
      chapterName.value = chapterName.value.trim();
      if (!demo) {
        busy(true);
        try {
          if (!await verifyEmail()) return;
        } catch (error) {
          feedback(byId('email-status'), recoverVerification(error) || error.message);
          return;
        } finally {
          busy(false);
        }
      }
    }
    if (form.id === 'personalize' && photoFile.files.length && !photoData) {
      feedback(photoFeedback, 'Your photo is loading.');
      return;
    }
    if (form.id === 'review') {
      await confirmChapter();
      return;
    }
    if (form.id === 'training') {
      if (trainingContinue.disabled) return;
      trainingCompleted = true;
    }
    const response = form.querySelector('textarea');
    if (response) response.value = response.value.trim();
    openStep(currentStep + 1);
  });
});

async function initialize() {
  if (demo) seedDemo();
  if (!demo) {
    if (!joinKey || !/^[A-Za-z0-9_-]{43}$/.test(joinKey)) {
      byId('entry-status').textContent = 'Open the chapter setup link shared by TimeBack.';
      byId('entry-status').hidden = false;
      return;
    }
    if (!apiBase || (!localhost && test)) {
      byId('entry-status').textContent = 'Chapter setup is not available yet.';
      byId('entry-status').hidden = false;
      return;
    }
    if (!renderTraining()) {
      byId('entry-status').textContent = 'The training video is not available yet.';
      byId('entry-status').hidden = false;
      return;
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem(invitationStorageKey));
      if (saved?.joinKey === joinKey && /^[A-Za-z0-9_-]{43}$/.test(saved.invitation)) {
        const result = await request('/receipt', 'GET', null, saved.invitation);
        if (result.claimed) {
          showReceipt(result);
          return;
        }
        invitation = saved.invitation;
        email.value = saved.address;
        email.dataset.pendingAddress = saved.address;
        code.required = true;
        byId('email-verify').hidden = false;
        resendCode.disabled = false;
        feedback(byId('email-status'), 'Enter your code or request a new one.');
      }
    } catch (error) {
      recoverVerification(error);
    }
  } else {
    renderTraining();
  }
  openStep(0, false);
}
initialize();
