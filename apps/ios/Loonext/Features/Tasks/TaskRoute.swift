import Foundation

/// The most stops a route opens with, the same as on the web.
let maxRouteStops = 9

/// Every different address they go to themselves, in the order the tasks are listed.
func routeStops(_ tasks: [TaskItem]) -> [String] {
    var stops: [String] = []
    for task in tasks where task.teammate_visit == nil {
        guard let street = task.addr_street, !street.isBlank else { continue }
        let address = [street, task.addr_city, task.addr_state, task.addr_postal_code, task.addr_country]
            .compactMap { $0 }
            .filter { !$0.isBlank }
            .joined(separator: ", ")
        if !stops.contains(address) { stops.append(address) }
    }
    return stops
}

/// Driving directions in Apple Maps to the last stop, by way of the ones before it.
func routeURL(_ stops: [String]) -> URL? {
    let stops = stops.prefix(maxRouteStops)
    guard let destination = stops.last else { return nil }
    var url = URLComponents(string: "https://maps.apple.com/directions")
    url?.queryItems = [
        URLQueryItem(name: "destination", value: destination),
        URLQueryItem(name: "mode", value: "driving"),
    ] + stops.dropLast().map { URLQueryItem(name: "waypoint", value: $0) }
    return url?.url
}
