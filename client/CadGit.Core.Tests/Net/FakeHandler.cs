using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace CadGit.Core.Tests.Net;

/// <summary>Handler giả: xếp sẵn phản hồi hoặc lỗi, ghi lại mọi request.</summary>
internal sealed class FakeHandler : HttpMessageHandler
{
    public readonly List<HttpRequestMessage> Requests = new List<HttpRequestMessage>();

    private readonly Queue<Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>>> _planned =
        new Queue<Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>>>();

    public void EnqueueJson(HttpStatusCode status, JToken body)
    {
        Enqueue((_, __) => Task.FromResult(JsonResponse(status, body)));
    }

    public void EnqueueRaw(HttpStatusCode status, string text)
    {
        Enqueue((_, __) => Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(text) }));
    }

    public void Enqueue(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> responder)
    {
        _planned.Enqueue(responder);
    }

    public void EnqueueError(Exception error)
    {
        Enqueue((_, __) => Task.FromException<HttpResponseMessage>(error));
    }

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Requests.Add(request);
        if (_planned.Count == 0)
            return Task.FromResult(JsonResponse(HttpStatusCode.InternalServerError, new JObject { ["error"] = "het-phan-hoi-gia" }));
        return _planned.Dequeue().Invoke(request, cancellationToken);
    }

    private static HttpResponseMessage JsonResponse(HttpStatusCode status, JToken body)
    {
        return new HttpResponseMessage(status)
        {
            Content = new StringContent(body.ToString(Newtonsoft.Json.Formatting.None), System.Text.Encoding.UTF8, "application/json"),
        };
    }
}

/// <summary>`SynchronizationContext` đơn luồng không tự bơm: phát hiện deadlock thật.</summary>
internal sealed class SingleThreadContext : SynchronizationContext
{
    public override void Post(SendOrPostCallback d, object? state)
    {
    }

    public override void Send(SendOrPostCallback d, object? state)
    {
        throw new InvalidOperationException("Khong duoc goi dong bo tren luong UI");
    }
}
