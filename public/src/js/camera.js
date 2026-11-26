// Acceso a la cámara del dispositivo. La foto se reduce y queda en window.camera.photo.
window.camera = (function () {
    var video = document.querySelector('#camera-video');
    var preview = document.querySelector('#photo-preview');
    var message = document.querySelector('#camera-message');
    var openButton = document.querySelector('#open-camera-btn');
    var captureButton = document.querySelector('#capture-btn');
    var fileInput = document.querySelector('#photo-file');
    var stream = null;
    var request = 0; // invalida permisos que llegan después de cerrar el formulario
    var api = { photo: null, stop: stop, reset: reset };

    function stop() {
        request++;
        if (stream) {
            stream.getTracks().forEach(function (track) { track.stop(); });
            stream = null;
        }
        video.srcObject = null;
        video.hidden = true;
        captureButton.hidden = true;
        openButton.hidden = false;
    }

    function reset() {
        stop();
        api.photo = null;
        preview.removeAttribute('src');
        preview.hidden = true;
        fileInput.value = '';
        message.textContent = '';
    }

    // Reduce a 640 px como máximo y comprime a JPEG para no llenar la base de datos.
    function keep(source, width, height) {
        var scale = Math.min(1, 640 / Math.max(width, height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
        api.photo = canvas.toDataURL('image/jpeg', 0.7);
        preview.src = api.photo;
        preview.hidden = false;
        message.textContent = '';
    }

    function unavailable() {
        message.textContent = 'No se pudo usar la cámara. Revisa el permiso o elige una imagen.';
    }

    openButton.addEventListener('click', function () {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return unavailable();
        stop();
        var current = request;
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
            .then(function (result) {
                if (current !== request) {
                    result.getTracks().forEach(function (track) { track.stop(); });
                    return;
                }
                stream = result;
                video.srcObject = stream;
                video.hidden = false;
                captureButton.hidden = false;
                openButton.hidden = true;
                preview.hidden = true;
                message.textContent = '';
            })
            .catch(unavailable);
    });

    captureButton.addEventListener('click', function () {
        if (!video.videoWidth) return;
        keep(video, video.videoWidth, video.videoHeight);
        stop();
    });

    fileInput.addEventListener('change', function () {
        var file = fileInput.files[0];
        if (!file) return;
        stop();
        var objectUrl = URL.createObjectURL(file);
        var image = new Image();
        image.onload = function () {
            keep(image, image.naturalWidth, image.naturalHeight);
            URL.revokeObjectURL(objectUrl);
        };
        image.onerror = function () {
            message.textContent = 'Ese archivo no es una imagen válida.';
            URL.revokeObjectURL(objectUrl);
        };
        image.src = objectUrl;
    });

    return api;
})();
